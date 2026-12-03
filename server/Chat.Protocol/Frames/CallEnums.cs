namespace Chat.Protocol;

/// <summary>通话媒体类型（protocol.md §3.1）。</summary>
public enum CallKind
{
    Audio,
    Video,
}

/// <summary>服务端通话状态机（存储为小写文本：ringing / connecting / active / ended）。</summary>
public enum CallState
{
    Ringing,
    Connecting,
    Active,
    Ended,
}
