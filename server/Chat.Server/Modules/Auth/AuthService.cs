using System.Security.Cryptography;
using System.Text;
using Chat.Protocol;
using Chat.Server.Common.Errors;
using Chat.Server.Common.Options;
using Chat.Server.Common.Security;
using Chat.Server.Data;
using Chat.Server.Data.Entities;
using Chat.Server.Realtime;
using Microsoft.AspNetCore.Http;
using Microsoft.EntityFrameworkCore;
using Microsoft.Extensions.Logging;
using Microsoft.Extensions.Options;

namespace Chat.Server.Modules.Auth;

/// <summary>登录/注册返回的用户信息（与 apps/web/src/api/auth.ts 的 AuthUser 对齐）。</summary>
public sealed record AuthUserDto(string UserId, string Email, string DisplayName, string? AvatarFileId, string Role);

/// <summary>认证成功结果：accessToken、刷新令牌及过期时间（UTC 毫秒）+ 用户信息。</summary>
public sealed record AuthSessionResult(
    string AccessToken,
    long ExpiresAt,
    AuthUserDto User,
    string RefreshToken,
    long RefreshExpiresAt);

/// <summary>刷新结果：新的 accessToken 与同一刷新令牌。</summary>
public sealed record RefreshSessionResult(string AccessToken, long ExpiresAt, string RefreshToken, long RefreshExpiresAt);

/// <summary>当前用户资料（与 apps/web/src/api/users.ts 的 UserProfile 对齐）。</summary>
public sealed record UserProfileDto(string UserId, string Email, string DisplayName, string? AvatarFileId, string Role, string Status, long CreatedAt, bool HasPassword);

/// <summary>F-13：登录设备列表项（Current 表示发起请求所用的 JWT 会话）。</summary>
public sealed record SessionInfoDto(string SessionId, string DeviceId, long CreatedAt, long LastSeenAt, bool Current);

/// <summary>
/// 账号认证业务（计划 §4.1 / §7）：邮箱验证码注册、验证码登录、密码登录、注销、当前用户资料。
/// 验证码校验/消费、JWT 签发与会话（sessions）落库都在本层；REST 端点只做参数绑定与响应映射。
/// </summary>
public sealed class AuthService
{
    private const int DisplayNameMaxLength = 32;
    private const int PasswordMinLength = 8;
    private const int PasswordMaxLength = 128;
    private const int DeviceIdMaxLength = 128;
    private const int CodeMaxLength = 16;
    private const int RefreshTokenByteLength = 32;

    /// <summary>F-12：可作为头像的文件 MIME 白名单（与上传校验一致）。</summary>
    private static readonly HashSet<string> AvatarMimeTypes = new(StringComparer.OrdinalIgnoreCase)
    {
        "image/png",
        "image/jpeg",
        "image/gif",
        "image/webp",
    };

    private readonly ChatDbContext _db;
    private readonly JwtOptions _jwtOptions;
    private readonly RateLimitOptions _rateLimitOptions;
    private readonly JwtTokenService _jwtTokens;
    private readonly LoginAttemptLimiter _loginAttempts;
    private readonly ConnectionManager _connections;
    private readonly ILogger<AuthService> _logger;

    public AuthService(
        ChatDbContext db,
        IOptions<JwtOptions> jwtOptions,
        IOptions<RateLimitOptions> rateLimitOptions,
        JwtTokenService jwtTokens,
        LoginAttemptLimiter loginAttempts,
        ConnectionManager connections,
        ILogger<AuthService> logger)
    {
        _db = db;
        _jwtOptions = jwtOptions.Value;
        _rateLimitOptions = rateLimitOptions.Value;
        _jwtTokens = jwtTokens;
        _loginAttempts = loginAttempts;
        _connections = connections;
        _logger = logger;
    }

    /// <summary>验证码注册：校验验证码 → 创建用户（role=user/status=active/email_verified_at）→ 签发 JWT。</summary>
    public async Task<AuthSessionResult> RegisterAsync(
        string? rawEmail,
        string? rawCode,
        string? rawDisplayName,
        string? password,
        string? deviceId,
        CancellationToken cancellationToken)
    {
        if (!EmailAddress.TryNormalize(rawEmail, out var email))
        {
            throw ApiException.ValidationFailed("邮箱格式不正确");
        }

        var displayName = (rawDisplayName ?? string.Empty).Trim();
        if (displayName.Length is < 1 or > DisplayNameMaxLength)
        {
            throw ApiException.ValidationFailed($"昵称长度应为 1~{DisplayNameMaxLength} 个字符");
        }

        if (displayName.Any(char.IsControl))
        {
            throw ApiException.ValidationFailed("昵称不能包含控制字符");
        }

        var code = (rawCode ?? string.Empty).Trim();
        if (code.Length is < 1 or > CodeMaxLength)
        {
            throw ApiException.ValidationFailed("验证码不能为空");
        }

        string? passwordHash = null;
        if (!string.IsNullOrEmpty(password))
        {
            if (password.Length is < PasswordMinLength or > PasswordMaxLength)
            {
                throw ApiException.ValidationFailed($"密码长度应为 {PasswordMinLength}~{PasswordMaxLength} 个字符");
            }

            passwordHash = PasswordHasher.Hash(password);
        }

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        if (await _db.Users.AnyAsync(user => user.Email == email, cancellationToken))
        {
            throw new ApiException(ErrorCodes.EmailAlreadyRegistered, "该邮箱已注册，请直接登录", StatusCodes.Status409Conflict);
        }

        await ConsumeEmailCodeAsync(email, EmailCodePurpose.Register, code, now, cancellationToken);

        var entity = new User
        {
            Id = Guid.NewGuid().ToString("D"),
            Email = email,
            DisplayName = displayName,
            PasswordHash = passwordHash,
            EmailVerifiedAt = now,
            Role = UserRole.User,
            Status = UserStatus.Active,
            CreatedAt = now,
        };

        _db.Users.Add(entity);
        try
        {
            await _db.SaveChangesAsync(cancellationToken);
        }
        catch (DbUpdateException)
        {
            // 并发注册同一邮箱时由 users.email 唯一索引兜底。
            throw new ApiException(ErrorCodes.EmailAlreadyRegistered, "该邮箱已注册，请直接登录", StatusCodes.Status409Conflict);
        }

        _logger.LogInformation("新用户注册成功：{UserId}（{Email}）", entity.Id, entity.Email);
        return await CreateSessionAsync(entity, NormalizeOptionalDeviceId(deviceId, "register"), now, cancellationToken);
    }

    /// <summary>验证码登录（purpose=login）：校验并消费验证码 → 签发 JWT + 写入会话。</summary>
    public async Task<AuthSessionResult> LoginWithCodeAsync(
        string? rawEmail,
        string? rawCode,
        string? deviceId,
        CancellationToken cancellationToken)
    {
        if (!EmailAddress.TryNormalize(rawEmail, out var email))
        {
            throw ApiException.ValidationFailed("邮箱格式不正确");
        }

        var code = (rawCode ?? string.Empty).Trim();
        if (code.Length is < 1 or > CodeMaxLength)
        {
            throw ApiException.ValidationFailed("验证码不能为空");
        }

        var normalizedDeviceId = RequireDeviceId(deviceId);
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();

        await ConsumeEmailCodeAsync(email, EmailCodePurpose.Login, code, now, cancellationToken);

        var user = await _db.Users.FirstOrDefaultAsync(item => item.Email == email, cancellationToken);
        if (user is null)
        {
            // 验证码已消费：先持久化再返回，避免记录残留可重放。
            await _db.SaveChangesAsync(cancellationToken);
            throw ApiException.Unauthorized("邮箱或验证码错误");
        }

        if (user.Status != UserStatus.Active)
        {
            await _db.SaveChangesAsync(cancellationToken);
            throw new ApiException(ErrorCodes.AccountDisabled, "账号已被禁用，请联系管理员", StatusCodes.Status403Forbidden);
        }

        return await CreateSessionAsync(user, normalizedDeviceId, now, cancellationToken);
    }

    /// <summary>密码登录：PBKDF2 校验 + 失败 5 次锁 5 分钟（内存计数）。</summary>
    public async Task<AuthSessionResult> LoginWithPasswordAsync(
        string? rawEmail,
        string? password,
        string? deviceId,
        CancellationToken cancellationToken)
    {
        if (!EmailAddress.TryNormalize(rawEmail, out var email))
        {
            throw ApiException.ValidationFailed("邮箱格式不正确");
        }

        var normalizedDeviceId = RequireDeviceId(deviceId);
        if (string.IsNullOrEmpty(password))
        {
            throw ApiException.ValidationFailed("密码不能为空");
        }

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var remainingLock = _loginAttempts.GetRemainingLockMilliseconds(email, now);
        if (remainingLock > 0)
        {
            throw BuildAccountLockedException(remainingLock);
        }

        var user = await _db.Users.FirstOrDefaultAsync(item => item.Email == email, cancellationToken);
        var verified = user is not null &&
                       !string.IsNullOrEmpty(user.PasswordHash) &&
                       PasswordHasher.Verify(password, user.PasswordHash);

        if (!verified)
        {
            var lockedMilliseconds = _loginAttempts.RecordFailure(email, now);
            if (lockedMilliseconds > 0)
            {
                throw BuildAccountLockedException(lockedMilliseconds);
            }

            throw new ApiException(ErrorCodes.PasswordInvalid, "邮箱或密码错误", StatusCodes.Status401Unauthorized);
        }

        if (user!.Status != UserStatus.Active)
        {
            throw new ApiException(ErrorCodes.AccountDisabled, "账号已被禁用，请联系管理员", StatusCodes.Status403Forbidden);
        }

        _loginAttempts.Clear(email);
        return await CreateSessionAsync(user, normalizedDeviceId, now, cancellationToken);
    }

    /// <summary>
    /// 刷新登录：校验刷新令牌与设备，复用会话 jti 重新签发 accessToken，并滑动刷新令牌有效期；
    /// 不新建会话、不轮换 jti 与刷新令牌。任何校验失败统一返回 401，不区分原因。
    /// </summary>
    public async Task<RefreshSessionResult> RefreshAsync(
        string? refreshToken,
        string? deviceId,
        CancellationToken cancellationToken)
    {
        if (string.IsNullOrWhiteSpace(refreshToken))
        {
            throw RefreshUnauthorized();
        }

        var normalizedDeviceId = (deviceId ?? string.Empty).Trim();
        if (normalizedDeviceId.Length == 0 || normalizedDeviceId.Length > DeviceIdMaxLength)
        {
            throw RefreshUnauthorized();
        }

        var nowUtcMilliseconds = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var hash = HashRefreshToken(refreshToken);
        var session = await _db.Sessions
            .FirstOrDefaultAsync(item => item.RefreshTokenHash == hash && item.RevokedAt == null, cancellationToken);

        if (session is null
            || session.RefreshExpiresAt is not { } refreshExpiresAt
            || refreshExpiresAt <= nowUtcMilliseconds
            || !string.Equals(session.DeviceId, normalizedDeviceId, StringComparison.Ordinal))
        {
            throw RefreshUnauthorized();
        }

        var user = await _db.Users.FirstOrDefaultAsync(item => item.Id == session.UserId, cancellationToken);
        if (user is null || user.Status != UserStatus.Active)
        {
            throw RefreshUnauthorized();
        }

        var now = DateTimeOffset.FromUnixTimeMilliseconds(nowUtcMilliseconds);
        var token = _jwtTokens.CreateToken(user, session.JwtId, now);
        session.RefreshExpiresAt = now.AddDays(RefreshTokenDays).ToUnixTimeMilliseconds();
        session.LastSeenAt = nowUtcMilliseconds;
        await _db.SaveChangesAsync(cancellationToken);

        _logger.LogInformation(
            "刷新 JWT：用户 {UserId}，会话 {SessionId}，过期 {ExpiresAt}",
            user.Id,
            session.Id,
            token.ExpiresAt);
        return new RefreshSessionResult(token.AccessToken, token.ExpiresAt, refreshToken, session.RefreshExpiresAt.Value);
    }

    /// <summary>注销当前会话：按 jti 置 sessions.revoked_at，之后同一 token 校验失败（401）。</summary>
    public async Task LogoutAsync(string userId, string jwtId, CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var affected = await _db.Sessions
            .Where(session => session.JwtId == jwtId && session.UserId == userId && session.RevokedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(session => session.RevokedAt, now), cancellationToken);

        if (affected == 0)
        {
            throw ApiException.Unauthorized("会话不存在或已失效");
        }
    }

    /// <summary>
    /// F-13：当前用户未撤销的登录会话（按 lastSeenAt 降序；Current 标识发起请求的 JWT 会话）。
    /// </summary>
    public async Task<IReadOnlyList<SessionInfoDto>> ListSessionsAsync(
        string userId,
        string? currentJwtId,
        CancellationToken cancellationToken)
    {
        var sessions = await _db.Sessions.AsNoTracking()
            .Where(session => session.UserId == userId && session.RevokedAt == null)
            .OrderByDescending(session => session.LastSeenAt)
            .ThenByDescending(session => session.CreatedAt)
            .ToListAsync(cancellationToken);

        return sessions
            .Select(session => new SessionInfoDto(
                session.Id,
                session.DeviceId,
                session.CreatedAt,
                session.LastSeenAt,
                !string.IsNullOrEmpty(currentJwtId)
                    && string.Equals(session.JwtId, currentJwtId, StringComparison.Ordinal)))
            .ToList();
    }

    /// <summary>
    /// F-13：按会话 ID 远程下号（软撤销）。会话不存在或不属于当前用户 → NOT_FOUND（不泄漏存在性）；
    /// 已撤销 → 幂等成功。撤销后由调用方踢掉该会话的 WS 连接。
    /// </summary>
    public async Task RevokeSessionAsync(string userId, string sessionId, CancellationToken cancellationToken)
    {
        var session = await _db.Sessions.AsNoTracking()
            .FirstOrDefaultAsync(item => item.Id == sessionId && item.UserId == userId, cancellationToken);
        if (session is null)
        {
            throw ApiException.NotFound("会话不存在");
        }

        if (session.RevokedAt is not null)
        {
            return;
        }

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        await _db.Sessions
            .Where(item => item.Id == sessionId && item.UserId == userId && item.RevokedAt == null)
            .ExecuteUpdateAsync(setters => setters.SetProperty(item => item.RevokedAt, now), cancellationToken);
        _logger.LogInformation("远程下号：用户 {UserId} 退出会话 {SessionId}", userId, sessionId);
    }

    /// <summary>当前登录用户资料（禁用/不存在视为未登录）。</summary>
    public async Task<UserProfileDto> GetProfileAsync(string userId, CancellationToken cancellationToken)
    {
        var user = await _db.Users.AsNoTracking().FirstOrDefaultAsync(item => item.Id == userId, cancellationToken);
        if (user is null || user.Status != UserStatus.Active)
        {
            throw ApiException.Unauthorized("登录状态已失效，请重新登录");
        }

        return new UserProfileDto(
            user.Id,
            user.Email,
            user.DisplayName,
            user.AvatarFileId,
            user.Role.ToString().ToLowerInvariant(),
            user.Status.ToString().ToLowerInvariant(),
            user.CreatedAt,
            user.PasswordHash is not null);
    }

    /// <summary>
    /// F-12：修改当前用户昵称与头像引用（计划 §F-12）。两项至少一项，null 表示不修改；
    /// displayName 去空白后 1~32 字符且不含控制字符；头像只能引用本人上传的图片文件；返回最新资料。
    /// </summary>
    public async Task<UserProfileDto> UpdateProfileAsync(
        string userId,
        string? displayName,
        string? avatarFileId,
        CancellationToken cancellationToken)
    {
        if (displayName is null && avatarFileId is null)
        {
            throw ApiException.ValidationFailed("displayName 与 avatarFileId 至少提供一个");
        }

        var user = await _db.Users.FirstOrDefaultAsync(item => item.Id == userId, cancellationToken);
        if (user is null || user.Status != UserStatus.Active)
        {
            throw ApiException.Unauthorized("登录状态已失效，请重新登录");
        }

        if (displayName is not null)
        {
            user.DisplayName = NormalizeDisplayName(displayName);
        }

        if (avatarFileId is not null)
        {
            user.AvatarFileId = await ValidateAvatarFileAsync(userId, avatarFileId, cancellationToken);
        }

        await _db.SaveChangesAsync(cancellationToken);
        _logger.LogInformation("更新个人资料：用户 {UserId}", user.Id);

        return new UserProfileDto(
            user.Id,
            user.Email,
            user.DisplayName,
            user.AvatarFileId,
            user.Role.ToString().ToLowerInvariant(),
            user.Status.ToString().ToLowerInvariant(),
            user.CreatedAt,
            user.PasswordHash is not null);
    }

    /// <summary>
    /// F-13：修改/设置密码（计划 §F-13）。已有密码时必须校验旧密码；新密码 8~128 且不得与当前密码相同；
    /// 从未设置过密码的用户忽略旧密码直接设置（即「设置密码」）；不撤销已有会话。
    /// </summary>
    public async Task ChangePasswordAsync(
        string userId,
        string? oldPassword,
        string newPassword,
        CancellationToken cancellationToken)
    {
        var user = await _db.Users.FirstOrDefaultAsync(item => item.Id == userId, cancellationToken);
        if (user is null || user.Status != UserStatus.Active)
        {
            throw ApiException.Unauthorized("登录状态已失效，请重新登录");
        }

        if (string.IsNullOrEmpty(newPassword) ||
            newPassword.Length is < PasswordMinLength or > PasswordMaxLength)
        {
            throw ApiException.ValidationFailed($"密码长度应为 {PasswordMinLength}~{PasswordMaxLength} 个字符");
        }

        var hasPassword = !string.IsNullOrEmpty(user.PasswordHash);
        if (hasPassword)
        {
            if (string.IsNullOrEmpty(oldPassword) || !PasswordHasher.Verify(oldPassword, user.PasswordHash!))
            {
                throw new ApiException(ErrorCodes.PasswordInvalid, "旧密码不正确", StatusCodes.Status401Unauthorized);
            }

            if (PasswordHasher.Verify(newPassword, user.PasswordHash!))
            {
                throw ApiException.ValidationFailed("新密码不能与当前密码相同");
            }
        }

        user.PasswordHash = PasswordHasher.Hash(newPassword);
        await _db.SaveChangesAsync(cancellationToken);
        _loginAttempts.Clear(user.Email);
        _logger.LogInformation("修改密码：用户 {UserId}", user.Id);
    }

    /// <summary>
    /// F-13：邮箱验证码重置密码（计划 §F-13）。先消费 reset 用途验证码，再按邮箱查找用户；
    /// 邮箱不存在/已禁用时仍消费并落库消费记录（防重放），随后返回统一错误，不泄漏账号是否存在；
    /// 成功后更新密码哈希并清除登录失败计数，不撤销已有会话。
    /// </summary>
    public async Task ResetPasswordAsync(
        string? rawEmail,
        string? code,
        string? newPassword,
        CancellationToken cancellationToken)
    {
        if (!EmailAddress.TryNormalize(rawEmail, out var email))
        {
            throw ApiException.ValidationFailed("邮箱格式不正确");
        }

        if (string.IsNullOrEmpty(code) || code.Length > CodeMaxLength)
        {
            throw ApiException.ValidationFailed("验证码格式不正确");
        }

        if (string.IsNullOrEmpty(newPassword) ||
            newPassword.Length is < PasswordMinLength or > PasswordMaxLength)
        {
            throw ApiException.ValidationFailed($"密码长度应为 {PasswordMinLength}~{PasswordMaxLength} 个字符");
        }

        var now = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        await ConsumeEmailCodeAsync(email, EmailCodePurpose.Reset, code, now, cancellationToken);

        var user = await _db.Users.FirstOrDefaultAsync(item => item.Email == email, cancellationToken);
        if (user is null || user.Status != UserStatus.Active)
        {
            // 邮箱不存在/禁用：保留消费结果（验证码已删除，避免被重放），返回不泄漏存在性的统一错误。
            await _db.SaveChangesAsync(cancellationToken);
            _logger.LogInformation("密码重置失败：邮箱未注册或账号不可用");
            throw ApiException.Unauthorized("邮箱或验证码错误");
        }

        user.PasswordHash = PasswordHasher.Hash(newPassword);
        await _db.SaveChangesAsync(cancellationToken);
        _loginAttempts.Clear(email);
        _logger.LogInformation("重置密码：用户 {UserId}", user.Id);
    }

    private static string NormalizeDisplayName(string raw)
    {
        var value = raw.Trim();
        if (value.Length is < 1 or > DisplayNameMaxLength)
        {
            throw ApiException.ValidationFailed($"昵称长度应为 1~{DisplayNameMaxLength} 个字符");
        }

        foreach (var character in value)
        {
            if (char.IsControl(character))
            {
                throw ApiException.ValidationFailed("昵称不能包含控制字符");
            }
        }

        return value;
    }

    private async Task<string> ValidateAvatarFileAsync(string userId, string rawFileId, CancellationToken cancellationToken)
    {
        var fileId = rawFileId.Trim();
        if (fileId.Length is < 1 or > 64 || fileId.Any(char.IsWhiteSpace))
        {
            throw ApiException.ValidationFailed("avatarFileId 格式不正确");
        }

        var file = await _db.Files.AsNoTracking().FirstOrDefaultAsync(item => item.Id == fileId, cancellationToken);
        if (file is null)
        {
            throw ApiException.ValidationFailed("头像文件不存在");
        }

        if (file.OwnerId != userId)
        {
            throw ApiException.Forbidden("只能使用自己上传的文件作为头像");
        }

        if (!AvatarMimeTypes.Contains(file.Mime))
        {
            throw ApiException.Forbidden("头像仅支持图片文件");
        }

        return file.Id;
    }

    /// <summary>
    /// 校验并消费邮箱验证码：取该邮箱+用途最新一条记录，按哈希恒定时间比较；
    /// 错误累加 attempts（达到上限作废），成功则删除记录（一次性）。
    /// </summary>
    private async Task ConsumeEmailCodeAsync(
        string email,
        EmailCodePurpose purpose,
        string code,
        long nowUtcMilliseconds,
        CancellationToken cancellationToken)
    {
        var latest = await _db.EmailCodes
            .Where(item => item.Email == email && item.Purpose == purpose)
            .OrderByDescending(item => item.CreatedAt)
            .FirstOrDefaultAsync(cancellationToken);

        if (latest is null)
        {
            throw new ApiException(ErrorCodes.CodeInvalid, "验证码错误或已失效", StatusCodes.Status400BadRequest);
        }

        if (latest.ExpiresAt <= nowUtcMilliseconds)
        {
            throw new ApiException(ErrorCodes.CodeExpired, "验证码已过期，请重新获取", StatusCodes.Status400BadRequest);
        }

        var maxAttempts = Math.Max(1, _rateLimitOptions.EmailCodeMaxAttempts);
        if (latest.Attempts >= maxAttempts)
        {
            throw new ApiException(ErrorCodes.CodeAttemptsExceeded, "验证码错误次数过多，请重新获取", StatusCodes.Status400BadRequest);
        }

        if (!EmailCodeHasher.Verify(_jwtOptions.Key, email, purpose, code, latest.CodeHash))
        {
            latest.Attempts++;
            await _db.SaveChangesAsync(cancellationToken);
            if (latest.Attempts >= maxAttempts)
            {
                throw new ApiException(ErrorCodes.CodeAttemptsExceeded, "验证码错误次数过多，请重新获取", StatusCodes.Status400BadRequest);
            }

            throw new ApiException(ErrorCodes.CodeInvalid, "验证码错误", StatusCodes.Status400BadRequest);
        }

        _db.EmailCodes.Remove(latest);
    }

    /// <summary>
    /// 创建会话（sessions.jwt_id = jti）并签发 JWT 与刷新令牌；
    /// 同一用户同一非空 deviceId 的其他未撤销会话会被撤销，并在保存后踢掉其在线连接。
    /// </summary>
    private async Task<AuthSessionResult> CreateSessionAsync(
        User user,
        string deviceId,
        long nowUtcMilliseconds,
        CancellationToken cancellationToken)
    {
        var now = DateTimeOffset.FromUnixTimeMilliseconds(nowUtcMilliseconds);
        var jwtId = Guid.NewGuid().ToString("N");
        var token = _jwtTokens.CreateToken(user, jwtId, now);
        var refreshToken = GenerateRefreshToken();
        var refreshExpiresAt = now.AddDays(RefreshTokenDays).ToUnixTimeMilliseconds();

        var replacedSessionIds = new List<string>();
        if (!string.IsNullOrEmpty(deviceId))
        {
            var replacedSessions = await _db.Sessions
                .Where(session => session.UserId == user.Id
                    && session.DeviceId == deviceId
                    && session.RevokedAt == null)
                .ToListAsync(cancellationToken);
            foreach (var session in replacedSessions)
            {
                session.RevokedAt = nowUtcMilliseconds;
                replacedSessionIds.Add(session.Id);
            }
        }

        _db.Sessions.Add(new Session
        {
            Id = Guid.NewGuid().ToString("D"),
            UserId = user.Id,
            DeviceId = deviceId,
            JwtId = jwtId,
            CreatedAt = nowUtcMilliseconds,
            LastSeenAt = nowUtcMilliseconds,
            RefreshTokenHash = HashRefreshToken(refreshToken),
            RefreshExpiresAt = refreshExpiresAt,
        });

        await _db.SaveChangesAsync(cancellationToken);

        _logger.LogInformation(
            "签发 JWT：用户 {UserId}，设备 {DeviceId}，过期 {ExpiresAt}，替换会话 {ReplacedSessions}",
            user.Id,
            deviceId,
            token.ExpiresAt,
            replacedSessionIds.Count);

        if (replacedSessionIds.Count > 0)
        {
            await KickReplacedSessionsAsync(user.Id, replacedSessionIds, cancellationToken);
        }

        return new AuthSessionResult(
            token.AccessToken,
            token.ExpiresAt,
            new AuthUserDto(
                user.Id,
                user.Email,
                user.DisplayName,
                user.AvatarFileId,
                user.Role.ToString().ToLowerInvariant()),
            refreshToken,
            refreshExpiresAt);
    }

    /// <summary>踢掉被同设备重新登录替换的旧会话的在线连接（新会话此时尚未建立连接）。</summary>
    private async Task KickReplacedSessionsAsync(
        string userId,
        List<string> sessionIds,
        CancellationToken cancellationToken)
    {
        foreach (var connection in _connections.GetConnections(userId))
        {
            if (connection.SessionId is null
                || !sessionIds.Contains(connection.SessionId, StringComparer.Ordinal))
            {
                continue;
            }

            _connections.Unregister(connection);
            try
            {
                await connection.KickAsync("该设备已重新登录", cancellationToken);
            }
            catch (Exception exception) when (exception is OperationCanceledException or ObjectDisposedException)
            {
                // 连接已断开或请求已取消，不影响新会话创建结果。
            }
        }
    }

    private int RefreshTokenDays => Math.Max(1, _jwtOptions.RefreshTokenDays);

    private static string GenerateRefreshToken()
    {
        var bytes = RandomNumberGenerator.GetBytes(RefreshTokenByteLength);
        return Convert.ToBase64String(bytes).TrimEnd('=').Replace('+', '-').Replace('/', '_');
    }

    private static string HashRefreshToken(string refreshToken)
    {
        var hash = SHA256.HashData(Encoding.UTF8.GetBytes(refreshToken));
        return Convert.ToHexString(hash).ToLowerInvariant();
    }

    private static ApiException RefreshUnauthorized() => ApiException.Unauthorized("登录状态已失效，请重新登录");

    private static string RequireDeviceId(string? deviceId)
    {
        var value = (deviceId ?? string.Empty).Trim();
        if (value.Length == 0)
        {
            throw ApiException.ValidationFailed("deviceId 不能为空");
        }

        if (value.Length > DeviceIdMaxLength)
        {
            throw ApiException.ValidationFailed($"deviceId 过长（最多 {DeviceIdMaxLength} 个字符）");
        }

        return value;
    }

    private static string NormalizeOptionalDeviceId(string? deviceId, string fallbackPrefix)
    {
        var value = (deviceId ?? string.Empty).Trim();
        if (value.Length == 0)
        {
            return $"{fallbackPrefix}-{Guid.NewGuid():N}";
        }

        if (value.Length > DeviceIdMaxLength)
        {
            throw ApiException.ValidationFailed($"deviceId 过长（最多 {DeviceIdMaxLength} 个字符）");
        }

        return value;
    }

    private static ApiException BuildAccountLockedException(long remainingLockMilliseconds)
    {
        var minutes = Math.Max(1, (int)Math.Ceiling(remainingLockMilliseconds / 60_000d));
        return new ApiException(
            ErrorCodes.AccountLocked,
            $"登录失败次数过多，账号已锁定 {minutes} 分钟，请稍后再试",
            StatusCodes.Status429TooManyRequests);
    }
}
