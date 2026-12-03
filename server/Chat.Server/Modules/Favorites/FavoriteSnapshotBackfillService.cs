using Chat.Server.Data;
using Microsoft.EntityFrameworkCore;

namespace Chat.Server.Modules.Favorites;

/// <summary>
/// 启动时补齐旧收藏的内容快照（2026-11-23 快照上线，此前写入的收藏没有 snapshot_json）。
/// 先回填「原消息仍可访问」的旧收藏，再清理已无法恢复的旧记录（产品裁决：不可恢复的旧记录直接删除）。
/// 不做按标题猜测的批量改写：快照一经写入即为收藏时的原文，之后不再被启动任务覆盖。
/// 单次失败只记录警告，不影响服务启动。
/// </summary>
public sealed class FavoriteSnapshotBackfillService : IHostedService
{
    private readonly IServiceScopeFactory _scopeFactory;
    private readonly ILogger<FavoriteSnapshotBackfillService> _logger;

    public FavoriteSnapshotBackfillService(
        IServiceScopeFactory scopeFactory,
        ILogger<FavoriteSnapshotBackfillService> logger)
    {
        _scopeFactory = scopeFactory;
        _logger = logger;
    }

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        try
        {
            using var scope = _scopeFactory.CreateScope();
            var db = scope.ServiceProvider.GetRequiredService<ChatDbContext>();
            var favorites = scope.ServiceProvider.GetRequiredService<FavoritesService>();
            _logger.LogInformation("收藏快照补齐开始：SQLite {DbPath}", db.Database.GetDbConnection().DataSource);
            await favorites.BackfillSnapshotsAsync(cancellationToken);
            await favorites.PurgeUnavailableAsync(cancellationToken);
        }
        catch (Exception exception)
        {
            _logger.LogWarning(exception, "收藏快照补齐失败，下次启动重试");
        }
    }

    public Task StopAsync(CancellationToken cancellationToken) => Task.CompletedTask;
}
