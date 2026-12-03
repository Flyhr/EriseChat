namespace Chat.Server.Data.Entities;

/// <summary>
/// favorites：个人收藏（F-38，跨设备同步）。
/// 2026-11-23 起在收藏时写入内容快照（<see cref="SnapshotJson"/> + 会话标题 + 发送者资料），
/// 原消息被删除、撤回或会话被清空后收藏仍可查看；message_id 仅用于幂等去重与来源追溯，
/// 不再作为外键，也不随消息删除级联。主键 (user_id, message_id) 保证同账号对同一消息只收藏一次。
/// </summary>
public sealed class Favorite
{
    /// <summary>收藏归属账号。</summary>
    public string UserId { get; set; } = string.Empty;

    /// <summary>原消息 ID（messages.id）；仅用于幂等与追溯，不建外键。</summary>
    public string MessageId { get; set; } = string.Empty;

    /// <summary>收藏时间（UTC 毫秒）。</summary>
    public long CreatedAt { get; set; }

    /// <summary>收藏时的协议消息快照（camelCase JSON）；旧收藏为空，读取时回退到实时数据。</summary>
    public string? SnapshotJson { get; set; }

    /// <summary>收藏时的会话标题（单聊为对方昵称、群聊为群名）。</summary>
    public string? ConversationTitle { get; set; }

    /// <summary>收藏时的发送者显示名。</summary>
    public string? SenderName { get; set; }

    /// <summary>收藏时的发送者头像 files.id（可空）。</summary>
    public string? SenderAvatarFileId { get; set; }
}
