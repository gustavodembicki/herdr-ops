"""config.json, and the AI tools that can write a summary (focus.py uses it).

A connector takes a prompt and returns the command to run and what goes to its
standard input. Each runs with no tools it could act with and without the person's
hooks, skills and MCP servers: the prompt holds untrusted terminal text.
"""

import json
import os
import re

ON_BY_DEFAULT = {"focus": True, "contextTab": True, "briefings": False, "sessionSummaries": False}
NEEDS = {"briefings": "focus", "sessionSummaries": "contextTab"}
CARD = {"idPattern": r"\d{8,}", "idPrefix": "m-", "urlPattern": r"monday\.com/\S*/pulses/(\d{8,})"}
# What `herdr-app ls` and hc call each tool.
APPS = {"claude": ("claude", "claude-code"), "codex": ("codex",), "devin": ("devin",)}


def read_config(app_home):
    try:
        with open(os.path.join(app_home, "config.json"), encoding="utf-8") as handle:
            value = json.load(handle)
        return value if isinstance(value, dict) else {}
    except (OSError, ValueError):
        return {}


def part(config, *keys):
    for key in keys:
        config = config.get(key) if isinstance(config, dict) else None
    return config


def feature(config, name):
    chosen = part(config, "features", name)
    on = chosen if isinstance(chosen, bool) else ON_BY_DEFAULT[name]
    return on and (name not in NEEDS or feature(config, NEEDS[name]))


def writer(config):
    """The tool and model that write summaries."""
    agent, model = part(config, "ai", "summaries", "agent"), part(config, "ai", "summaries", "model")
    valid = isinstance(model, str) and re.match(r"^[\w.:/@\[\]-]+$", model)
    return agent if agent in APPS else "claude", model if valid else ""


def tracker(config):
    """How a card is named in a text and in shared "pr.own"; None while the tracker is off."""
    if part(config, "features", "tracker") is not True:
        return None
    given = part(config, "tracker") or {}
    found = {}
    for key, default in CARD.items():
        value = given.get(key)
        try:
            found[key] = value if isinstance(value, str) and (value or key == "idPrefix") and re.compile(value) else default
        except re.error:
            found[key] = default
    return found


def headless(agent, model, prompt, prompt_file, tool, state):
    """(command, standard input, extra environment) of one silent run."""
    pick = ["--model", model] if model else []
    if agent == "codex":
        return [tool("codex"), "exec", *pick, "--sandbox", "read-only", "--skip-git-repo-check", "--ephemeral",
                "--ignore-user-config", "--ignore-rules", "-"], prompt, {}
    if agent == "devin":
        config = os.path.join(state, "summarizer-config.json")
        if not os.path.exists(config):
            raise RuntimeError("missing %s (the config without hooks that Devin runs with; see the README)" % config)
        empty = os.path.join(state, "sum-config")
        os.makedirs(empty, mode=0o700, exist_ok=True)
        return [tool("devin"), "-p", *pick, "--config", config, "--respect-workspace-trust", "false",
                "--permission-mode", "normal", "--prompt-file", prompt_file], None, {"XDG_CONFIG_HOME": empty}
    return [tool("claude"), "-p", *pick, "--output-format", "text", "--tools", "", "--strict-mcp-config", "--setting-sources", "",
            "--disable-slash-commands", "--no-session-persistence"], prompt, {}
