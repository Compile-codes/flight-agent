"""Expose the tool registry over real MCP (stdio, mcp>=2), e.g. for Claude Code:

    claude mcp add flight-agent -- /path/to/backend/.venv/bin/python -m app.mcp_server
"""

import json

from mcp import types
from mcp.server.lowlevel import Server
from mcp.server.stdio import stdio_server

from .db import init_db
from .tools import call_tool, list_tools


async def on_list_tools(ctx, params) -> types.ListToolsResult:
    return types.ListToolsResult(tools=[
        types.Tool(name=s["name"], description=s["description"], input_schema=s["inputSchema"])
        for s in list_tools()
    ])


async def on_call_tool(ctx, params: types.CallToolRequestParams) -> types.CallToolResult:
    res = call_tool(params.name, dict(params.arguments or {}))
    text = res["content"] if isinstance(res["content"], str) else json.dumps(res["content"], default=str)
    return types.CallToolResult(content=[types.TextContent(type="text", text=text)], is_error=res["isError"])


server = Server("flight-agent", version="0.1.0", on_list_tools=on_list_tools, on_call_tool=on_call_tool)


async def main() -> None:
    init_db()
    async with stdio_server() as (r, w):
        await server.run(r, w, server.create_initialization_options())


if __name__ == "__main__":
    import anyio

    anyio.run(main)
