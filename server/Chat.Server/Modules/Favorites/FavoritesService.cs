using System.Text.Json;
using Chat.Protocol;
using Chat.Server.Common.Errors;
using Chat.Server.Data;
using Chat.Server.Data.Entities;
using Chat.Server.Modules.Conversations;
using Microsoft.EntityFrameworkCore;
using ProtocolMessage = Chat.Protocol.Frames.Message;

namespace Chat.Server.Modules.Favorites;

/// <summary>
/// 个人收藏条目（F-38）：快照 + 当前可访问状态。
/// <see cref="Message"/> 仅在 <see cref="Available"/> 为 true 时非空；不可用条目客户端不得展示正文/附件。
/// </summary>
public sealed record FavoriteItemDto(
    string MessageId,
    string ConversationId,
    string ConversationTitle,
    string SenderName,
    bool Available,
    long FavoritedAt,
    ProtocolMessage? Message,
    /// <summary>发送者头像 files.id（2026-11-11 追加，可空；旧客户端忽略该字段）。</summary>
    string? SenderAvatarFileId = null,
    /// <summary>
    /// 内容来自写入时保存的快照（2026-11-23 追加）。
    /// true 时客户端不得因原消息撤回/编辑/退群改写该条目；false 为升级前的旧记录，按实时数据展示。
    /// </summary>
    bool Snapshot = false);

/// <summary>
/// 个人收藏（F-38，protocol/protocol.md §7 第 13 条）：SQLite 为事实源。
/// 2026-11-23 起收藏写入内容快照（序列化后的协议消息 + 会话标题 + 发送者资料），
/// 原消息被删除、撤回或会话被清空后仍可查看；新增/取消幂等，可安全重试。
/// </summary>
public sealed class FavoritesService
{
    /// <summary>单账号收藏上限（与旧本地版一致）。</summary>
    public const int MaxFavorites = 500;

    private const int MessageIdMaxLength = 64;

    /// <summary>查不到单聊对方昵称时的兜底来源名；修复任务按这个字面量识别历史回填错误。</summary>
    private const string FallbackDirectTitle = "单聊";

    private static readonly MessageType[] FavoritableTypes =
    [
        MessageType.Text,
        MessageType.Image,
        MessageType.File,
        MessageType.Voice,
    ];

    private readonly ChatDbContext _db;
    private readonly ILogger<FavoritesService> _logger;

    public FavoritesService(ChatDbContext db, ILogger<FavoritesService> logger)
    {
        _db = db;
        _logger = logger;
    }

    /// <summary>当前账号的收藏列表（按收藏时间倒序）；有快照的条目恒为可用。</summary>
    public async Task<IReadOnlyList<FavoriteItemDto>> ListAsync(string userId, CancellationToken cancellationToken)
    {
        var favorites = await _db.Favorites.AsNoTracking()
            .Where(favorite => favorite.UserId == userId)
            .OrderByDescending(favorite => favorite.CreatedAt)
            .ThenByDescending(favorite => favorite.MessageId)
            .ToListAsync(cancellationToken);

        if (favorites.Count == 0)
        {
            return [];
        }

        var byMessageId = new Dictionary<string, FavoriteItemDto>(StringComparer.Ordinal);
        var legacy = new List<Favorite>();
        foreach (var favorite in favorites)
        {
            var snapshot = TryReadSnapshot(favorite);
            if (snapshot is null)
            {
                legacy.Add(favorite);
                continue;
            }

            byMessageId[favorite.MessageId] = new FavoriteItemDto(
                favorite.MessageId,
                snapshot.ConversationId,
                favorite.ConversationTitle ?? string.Empty,
                favorite.SenderName ?? "未知用户",
                true,
                favorite.CreatedAt,
                snapshot,
                favorite.SenderAvatarFileId,
                Snapshot: true);
        }

        if (legacy.Count > 0)
        {
            foreach (var item in await BuildLegacyItemsAsync(userId, legacy, cancellationToken))
            {
                byMessageId[item.MessageId] = item;
            }
        }

        // 保持按收藏时间倒序的原顺序。
        return favorites
            .Select(favorite => byMessageId.GetValueOrDefault(favorite.MessageId))
            .Where(item => item is not null)
            .Select(item => item!)
            .ToList();
    }

    /// <summary>新增收藏；已收藏时幂等返回现有条目，达到 500 条上限时返回 VALIDATION_FAILED。</summary>
    public async Task<FavoriteItemDto> AddAsync(string userId, string? messageId, CancellationToken cancellationToken)
    {
        var id = NormalizeMessageId(messageId);

        // F-40：原消息状态、成员资格、快照序列化与插入必须在同一写事务内完成。
        // 否则校验后、写入前发生撤回/退群时，仍可能把已失效内容写成收藏快照。
        await using var transaction = await _db.Database.BeginTransactionAsync(cancellationToken);

        var existing = await _db.Favorites.AsNoTracking()
            .FirstOrDefaultAsync(favorite => favorite.UserId == userId && favorite.MessageId == id, cancellationToken);
        if (existing is not null)
        {
            return await BuildItemAsync(existing, cancellationToken);
        }

        var message = await _db.Messages.AsNoTracking()
            .FirstOrDefaultAsync(row => row.Id == id, cancellationToken)
            ?? throw new ApiException(ErrorCodes.NotFound, "消息不存在", 404);

        if (message.DeletedAt is not null)
        {
            throw ApiException.ValidationFailed("已撤回的消息不能收藏");
        }

        if (!FavoritableTypes.Contains(message.MsgType))
        {
            throw ApiException.ValidationFailed("该消息类型不支持收藏");
        }

        var isMember = await _db.ConversationMembers.AsNoTracking()
            .AnyAsync(member => member.UserId == userId && member.ConversationId == message.ConversationId, cancellationToken);
        if (!isMember)
        {
            throw new ApiException(ErrorCodes.NotMember, "你不是该会话成员", 403);
        }

        var protocolMessage = ConversationService.ToProtocolMessage(message);
        var snapshotJson = JsonSerializer.Serialize(protocolMessage, Chat.Protocol.Frames.FrameCodec.JsonOptions);
        var conversation = await _db.Conversations.AsNoTracking()
            .FirstOrDefaultAsync(row => row.Id == message.ConversationId, cancellationToken);
        var directTitles = conversation is null
            ? new Dictionary<string, string>(StringComparer.Ordinal)
            : await LoadDirectConversationTitlesAsync(userId, [conversation], cancellationToken);
        var conversationTitle = ConversationTitleOf(conversation, directTitles);
        var sender = await _db.Users.AsNoTracking()
            .Where(user => user.Id == message.SenderId)
            .Select(user => new { user.DisplayName, user.AvatarFileId })
            .FirstOrDefaultAsync(cancellationToken);
        var senderName = sender?.DisplayName ?? "未知用户";

        // F-38 收尾：500 上限判断与插入在同一条 SQL 内原子执行，避免并发下超过上限；
        // ON CONFLICT DO NOTHING 让重复收藏幂等，不产生第二条记录。
        var createdAt = DateTimeOffset.UtcNow.ToUnixTimeMilliseconds();
        var inserted = await _db.Database.ExecuteSqlInterpolatedAsync(
            $"""
            INSERT INTO favorites (user_id, message_id, created_at, snapshot_json, conversation_title, sender_name, sender_avatar_file_id)
            SELECT {userId}, {id}, {createdAt}, {snapshotJson}, {conversationTitle}, {senderName}, {sender?.AvatarFileId}
            WHERE (SELECT COUNT(*) FROM favorites WHERE user_id = {userId}) < {MaxFavorites}
            ON CONFLICT(user_id, message_id) DO NOTHING
            """,
            cancellationToken);
        if (inserted == 0)
        {
            var conflicted = await _db.Favorites.AsNoTracking()
                .FirstOrDefaultAsync(row => row.UserId == userId && row.MessageId == id, cancellationToken);
            if (conflicted is not null)
            {
                // 并发重复收藏：另一请求已写入，按幂等返回现有条目。
                return await BuildItemAsync(conflicted, cancellationToken);
            }

            throw ApiException.ValidationFailed($"收藏已达上限（最多 {MaxFavorites} 条）");
        }

        _logger.LogInformation("收藏新增：用户 {UserId} 消息 {MessageId}（含内容快照）", userId, id);
        await transaction.CommitAsync(cancellationToken);
        return new FavoriteItemDto(
            id,
            message.ConversationId,
            conversationTitle,
            senderName,
            true,
            createdAt,
            protocolMessage,
            sender?.AvatarFileId,
            Snapshot: true);
    }

    /// <summary>取消收藏；不存在时同样视为成功（幂等），返回是否实际删除。</summary>
    public async Task<bool> RemoveAsync(string userId, string? messageId, CancellationToken cancellationToken)
    {
        var id = NormalizeMessageId(messageId);
        var removed = await _db.Favorites
            .Where(favorite => favorite.UserId == userId && favorite.MessageId == id)
            .ExecuteDeleteAsync(cancellationToken);
        if (removed > 0)
        {
            _logger.LogInformation("收藏取消：用户 {UserId} 消息 {MessageId}", userId, id);
        }

        return removed > 0;
    }

    /// <summary>旧收藏（无快照）读取：按原消息与当前成员关系计算可访问性。</summary>
    private async Task<List<FavoriteItemDto>> BuildLegacyItemsAsync(
        string userId,
        IReadOnlyList<Favorite> favorites,
        CancellationToken cancellationToken)
    {
        var messageIds = favorites.Select(favorite => favorite.MessageId).Distinct(StringComparer.Ordinal).ToList();
        var messages = await _db.Messages.AsNoTracking()
            .Where(message => messageIds.Contains(message.Id))
            .ToDictionaryAsync(message => message.Id, cancellationToken);

        var conversationIds = messages.Values.Select(message => message.ConversationId).Distinct(StringComparer.Ordinal).ToList();
        var memberships = await _db.ConversationMembers.AsNoTracking()
            .Where(member => member.UserId == userId && conversationIds.Contains(member.ConversationId))
            .Select(member => member.ConversationId)
            .ToListAsync(cancellationToken);
        var memberSet = memberships.ToHashSet(StringComparer.Ordinal);

        var conversations = await _db.Conversations.AsNoTracking()
            .Where(conversation => conversationIds.Contains(conversation.Id))
            .ToDictionaryAsync(conversation => conversation.Id, cancellationToken);

        var senderIds = messages.Values.Select(message => message.SenderId).Distinct(StringComparer.Ordinal).ToList();
        var senderProfiles = await _db.Users.AsNoTracking()
            .Where(user => senderIds.Contains(user.Id))
            .Select(user => new { user.Id, user.DisplayName, user.AvatarFileId })
            .ToDictionaryAsync(row => row.Id, row => row, cancellationToken);

        var directTitles = await LoadDirectConversationTitlesAsync(userId, conversations.Values, cancellationToken);

        var items = new List<FavoriteItemDto>(favorites.Count);
        foreach (var favorite in favorites)
        {
            if (!messages.TryGetValue(favorite.MessageId, out var message))
            {
                items.Add(new FavoriteItemDto(favorite.MessageId, string.Empty, string.Empty, string.Empty, false, favorite.CreatedAt, null));
                continue;
            }

            var available = message.DeletedAt is null && memberSet.Contains(message.ConversationId);
            conversations.TryGetValue(message.ConversationId, out var conversation);
            senderProfiles.TryGetValue(message.SenderId, out var sender);
            items.Add(new FavoriteItemDto(
                favorite.MessageId,
                message.ConversationId,
                ConversationTitleOf(conversation, directTitles),
                sender?.DisplayName ?? "未知用户",
                available,
                favorite.CreatedAt,
                available ? ConversationService.ToProtocolMessage(message) : null,
                sender?.AvatarFileId));
        }

        return items;
    }

    private async Task<FavoriteItemDto> BuildItemAsync(Favorite favorite, CancellationToken cancellationToken)
    {
        var snapshot = TryReadSnapshot(favorite);
        if (snapshot is not null)
        {
            return new FavoriteItemDto(
                favorite.MessageId,
                snapshot.ConversationId,
                favorite.ConversationTitle ?? string.Empty,
                favorite.SenderName ?? "未知用户",
                true,
                favorite.CreatedAt,
                snapshot,
                favorite.SenderAvatarFileId,
                Snapshot: true);
        }

        var items = await BuildLegacyItemsAsync(favorite.UserId, [favorite], cancellationToken);
        return items[0];
    }

    /// <summary>
    /// 升级补齐（2026-11-23）：为「尚无快照但原消息仍可访问」的旧收藏补写内容快照。
    /// 已撤回、已删除、类型不可收藏或用户已不在会话的条目保持无快照，列表按「原消息不可用」展示；
    /// 幂等，可重复执行（服务启动时跑一次）。
    /// </summary>
    public async Task<int> BackfillSnapshotsAsync(CancellationToken cancellationToken)
    {
        var pending = await _db.Favorites.AsNoTracking()
            .Where(favorite => favorite.SnapshotJson == null || favorite.SnapshotJson == string.Empty)
            .ToListAsync(cancellationToken);
        if (pending.Count == 0)
        {
            return 0;
        }

        var messageIds = pending.Select(favorite => favorite.MessageId).Distinct(StringComparer.Ordinal).ToList();
        var messages = await _db.Messages.AsNoTracking()
            .Where(message => messageIds.Contains(message.Id)
                && message.DeletedAt == null
                && FavoritableTypes.Contains(message.MsgType))
            .ToDictionaryAsync(message => message.Id, cancellationToken);
        if (messages.Count == 0)
        {
            return 0;
        }

        var conversationIds = messages.Values.Select(message => message.ConversationId).Distinct(StringComparer.Ordinal).ToList();
        var conversations = await _db.Conversations.AsNoTracking()
            .Where(conversation => conversationIds.Contains(conversation.Id))
            .ToDictionaryAsync(conversation => conversation.Id, cancellationToken);

        var senderIds = messages.Values.Select(message => message.SenderId).Distinct(StringComparer.Ordinal).ToList();
        var senders = await _db.Users.AsNoTracking()
            .Where(user => senderIds.Contains(user.Id))
            .Select(user => new { user.Id, user.DisplayName, user.AvatarFileId })
            .ToDictionaryAsync(row => row.Id, row => row, cancellationToken);

        var userIds = pending.Select(favorite => favorite.UserId).Distinct(StringComparer.Ordinal).ToList();
        var memberships = await _db.ConversationMembers.AsNoTracking()
            .Where(member => userIds.Contains(member.UserId) && conversationIds.Contains(member.ConversationId))
            .Select(member => new { member.UserId, member.ConversationId })
            .ToListAsync(cancellationToken);
        var memberSet = memberships
            .Select(row => (row.UserId, row.ConversationId))
            .ToHashSet();

        // 同一账号可能有多段单聊：先按账号收集本批涉及的全部会话再查标题，
        // 否则缓存只记住首条会话，其余单聊会被永久写成「单聊」。
        var conversationsByUser = new Dictionary<string, List<Conversation>>(StringComparer.Ordinal);
        foreach (var favorite in pending)
        {
            if (!messages.TryGetValue(favorite.MessageId, out var pendingMessage)) continue;
            if (!memberSet.Contains((favorite.UserId, pendingMessage.ConversationId))) continue;
            if (!conversations.TryGetValue(pendingMessage.ConversationId, out var pendingConversation)) continue;
            AddConversationForUser(conversationsByUser, favorite.UserId, pendingConversation);
        }

        var directTitlesByUser = new Dictionary<string, IReadOnlyDictionary<string, string>>(StringComparer.Ordinal);
        foreach (var (ownerId, ownerConversations) in conversationsByUser)
        {
            directTitlesByUser[ownerId] = await LoadDirectConversationTitlesAsync(ownerId, ownerConversations, cancellationToken);
        }

        var updated = 0;
        foreach (var favorite in pending)
        {
            if (!messages.TryGetValue(favorite.MessageId, out var message))
            {
                continue;
            }

            if (!memberSet.Contains((favorite.UserId, message.ConversationId)))
            {
                continue;
            }

            conversations.TryGetValue(message.ConversationId, out var conversation);
            var directTitles = directTitlesByUser.TryGetValue(favorite.UserId, out var titles)
                ? titles
                : new Dictionary<string, string>(StringComparer.Ordinal);

            senders.TryGetValue(message.SenderId, out var sender);
            var snapshotJson = JsonSerializer.Serialize(
                ConversationService.ToProtocolMessage(message),
                Chat.Protocol.Frames.FrameCodec.JsonOptions);
            updated += await _db.Database.ExecuteSqlInterpolatedAsync(
                $"""
                UPDATE favorites
                SET snapshot_json = {snapshotJson},
                    conversation_title = {ConversationTitleOf(conversation, directTitles)},
                    sender_name = {sender?.DisplayName ?? "未知用户"},
                    sender_avatar_file_id = {sender?.AvatarFileId}
                WHERE user_id = {favorite.UserId} AND message_id = {favorite.MessageId}
                    AND (snapshot_json IS NULL OR snapshot_json = '')
                """,
                cancellationToken);
        }

        if (updated > 0)
        {
            _logger.LogInformation("收藏快照补齐：{Count} 条旧收藏已写入快照", updated);
        }

        return updated;
    }

    /// <summary>把会话按收藏人归组，同一账号的会话去重（回填时解析单聊标题用）。</summary>
    private static void AddConversationForUser(
        Dictionary<string, List<Conversation>> conversationsByUser,
        string userId,
        Conversation conversation)
    {
        if (!conversationsByUser.TryGetValue(userId, out var conversations))
        {
            conversations = [];
            conversationsByUser[userId] = conversations;
        }

        if (conversations.All(item => item.Id != conversation.Id))
        {
            conversations.Add(conversation);
        }
    }

    /// <summary>读取收藏快照；为空或损坏时返回 null，走旧收藏的实时读取路径。</summary>
    private static ProtocolMessage? TryReadSnapshot(Favorite favorite)
    {
        if (string.IsNullOrWhiteSpace(favorite.SnapshotJson))
        {
            return null;
        }

        try
        {
            return JsonSerializer.Deserialize<ProtocolMessage>(favorite.SnapshotJson, Chat.Protocol.Frames.FrameCodec.JsonOptions);
        }
        catch (JsonException)
        {
            return null;
        }
    }

    private async Task<IReadOnlyDictionary<string, string>> LoadDirectConversationTitlesAsync(
        string userId,
        IEnumerable<Conversation> conversations,
        CancellationToken cancellationToken)
    {
        var directIds = conversations
            .Where(conversation => conversation.Type == ConversationType.Direct)
            .Select(conversation => conversation.Id)
            .Distinct(StringComparer.Ordinal)
            .ToList();
        if (directIds.Count == 0)
        {
            return new Dictionary<string, string>(StringComparer.Ordinal);
        }

        var peers = await (
            from member in _db.ConversationMembers.AsNoTracking()
            join user in _db.Users.AsNoTracking() on member.UserId equals user.Id
            where directIds.Contains(member.ConversationId) && member.UserId != userId
            select new { member.ConversationId, user.DisplayName }).ToListAsync(cancellationToken);

        var titles = new Dictionary<string, string>(StringComparer.Ordinal);
        foreach (var peer in peers)
        {
            if (!string.IsNullOrWhiteSpace(peer.DisplayName))
            {
                titles.TryAdd(peer.ConversationId, peer.DisplayName);
            }
        }

        return titles;
    }

    /// <summary>
    /// 清理无法恢复的旧收藏：没有快照、原消息也已不可访问的条目在补写后仍无内容可展示。
    /// 产品裁决（2026-11-24）：这类旧记录直接删除，客户端分类不再显示「原消息不可用」。
    /// </summary>
    public async Task<int> PurgeUnavailableAsync(CancellationToken cancellationToken)
    {
        var removed = await _db.Favorites
            .Where(favorite => favorite.SnapshotJson == null || favorite.SnapshotJson == "")
            .ExecuteDeleteAsync(cancellationToken);
        if (removed > 0)
        {
            _logger.LogInformation("收藏清理：{Count} 条无法恢复的旧收藏已删除", removed);
        }

        return removed;
    }

    private static string ConversationTitleOf(Conversation? conversation, IReadOnlyDictionary<string, string> directTitles)
    {
        if (conversation is null)
        {
            return string.Empty;
        }

        if (conversation.Type == ConversationType.Group)
        {
            return string.IsNullOrWhiteSpace(conversation.Title) ? "群聊" : conversation.Title!.Trim();
        }

        return directTitles.GetValueOrDefault(conversation.Id) ?? FallbackDirectTitle;
    }

    private static string NormalizeMessageId(string? messageId)
    {
        var id = messageId?.Trim();
        if (string.IsNullOrEmpty(id) || id.Length > MessageIdMaxLength)
        {
            throw ApiException.ValidationFailed($"messageId 不能为空且长度不超过 {MessageIdMaxLength}");
        }

        return id;
    }
}
