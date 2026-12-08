enum DemoMermaid {
    static let sequence = """
    sequenceDiagram
      participant UI as iPhone app
      participant Y as yardd
      participant C as Codex CLI
      UI->>Y: Open session
      Y->>C: Start scripted turn
      C-->>Y: Stream events
      Note over Y: Append to event log
      Y-->>UI: WebSocket push
      UI->>Y: Reconnect and replay
      Y-->>UI: Restore the conversation
    """
}
