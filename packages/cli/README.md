# @triathlon/cli

Command-line client for Triathlon. Manage issues, cycles, inbox, docs, metrics, and the MCP proxy from your terminal.

## Install

```sh
npm i -g @triathlon/cli
```

## Quick start

```sh
tri login --url <url> --token <token>
tri pull
tri push
```

## Commands

```sh
tri search <query>             # Search issues and documents
tri cycles [list]              # List or manage cycles
tri inbox                      # List and read inbox items
tri docs upload <file>         # Upload a document
tri metrics                    # Show local metrics
tri mcp                        # Run the MCP stdio proxy
```

Run `tri --help` for the full command list.
