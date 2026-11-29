# Cenaly in Claude Desktop and Claude.ai

Claude Desktop and Claude.ai connect to remote MCP servers as **custom connectors** — no config file and no API key.

1. Open **Settings → Connectors → Add custom connector**.
2. Name: `Cenaly`. Remote MCP server URL:
   - international brands: `https://api.cenaly.com/llm/mcp/account`
   - Russian contour: `https://api.cenaly.ru/llm/mcp/account`
3. Click **Connect**. The Cenaly sign-in and consent screen opens: choose **Read-only** (recommended to start) or **Read & write**.
4. In a chat, enable the connector in the tools menu and start with: *"Read cenaly://account/vertical-profile and tell me what you can do for my business."*

Want to try without an account? Add a second connector with `https://api.cenaly.com/llm/mcp/sandbox` — a demo business; changes stay in your session and reset every hour.

## Skills

Claude.ai and Claude Desktop accept skills as uploaded folders (**Settings → Capabilities → Skills**, where available on your plan): zip one folder from [`../../skills/`](../../skills/) (for example `cenaly-accounting-books`) and upload it. Each skill works on its own; upload the ones you need.

## Revoke access

Remove the connector in Claude, or revoke the connection in the Cenaly admin app: **AI models → Connect your AI**.
