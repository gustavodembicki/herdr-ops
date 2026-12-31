"""python3 -m unittest discover -s tests: devin/focus_history.py, on a made-up Devin database."""

import json
import os
import sqlite3
import sys
import tempfile
import time
import unittest

sys.path.insert(0, os.path.join(os.path.dirname(__file__), "..", "agent"))
import focus_history as fh  # noqa: E402

NOW = 1_800_000_000
OLD = NOW - 3600


class Base(unittest.TestCase):
    def setUp(self):
        self.dir = tempfile.TemporaryDirectory()
        self.addCleanup(self.dir.cleanup)
        self.db = os.path.join(self.dir.name, "sessions.db")
        con = sqlite3.connect(self.db)
        con.executescript(
            "create table sessions(id text, title text, created_at int, last_activity_at int);"
            "create table prompt_history(id integer primary key, content text, timestamp int, session_id text, is_shell int default 0);"
            "create table message_nodes(session_id text, node_id int, chat_message text, created_at int);")
        con.close()
        self.root = os.path.join(self.dir.name, "history")
        self.records = {"A": {"tag": "card", "card": "111"}, "B": {"tag": "card", "card": "222"}}
        self.live = {}
        self.clock = NOW
        self.asked = []
        self.answer = json.dumps({"title": "T", "started": "s", "developed": "d", "decisions": ["model decision"], "finished": "f"})
        self.h = fh.History(self.root, self.db, records=lambda: self.records, cards=lambda: {}, terminal=lambda t, app="devin": self.live.get(t), ask=self.ask, redact=lambda t: t.replace("hunter2", "[redacted]"), now=lambda: self.clock)

    def ask(self, prompt):
        self.asked.append(prompt)
        if isinstance(self.answer, Exception):
            raise self.answer
        return self.answer

    def talk(self, session, turns, at=OLD, tools=None):
        con = sqlite3.connect(self.db)
        con.execute("delete from sessions where id=?", (session,))
        con.execute("insert into sessions values(?,?,?,?)", (session, "title " + session, at, at))
        node = con.execute("select coalesce(max(node_id),0) from message_nodes where session_id=?", (session,)).fetchone()[0]
        for i, (prompt, reply) in enumerate(turns):
            con.execute("insert into prompt_history(content,timestamp,session_id) values(?,?,?)", (prompt, at + i * 10, session))
            node += 1
            con.execute("insert into message_nodes values(?,?,?,?)", (session, node, json.dumps({"role": "assistant", "content": reply, "tool_calls": tools}), at + i * 10 + 5))
        con.commit()
        con.close()

    def start(self, space, session, terminal, state="idle"):
        self.h.record(space, "Space " + space, terminal, session)
        self.live[terminal] = {"session": session, "state": state}


class HistoryTest(Base):
    def test_a_tag_whose_history_is_off_is_not_summarized(self):
        self.talk("one", [("go", "ok")])
        self.start("A", "one", "t1")
        self.assertEqual(self.h.due(), [("A", "one")])
        self.h.tags = lambda: {"bug"}
        self.assertEqual(self.h.due(), [])
        self.records["A"]["tag"] = "bug"
        self.assertEqual(self.h.due(), [("A", "one")])

    def test_simultaneous_sessions_stay_in_their_own_space(self):
        self.talk("one", [("fix the web rule", "done web")])
        self.talk("two", [("sync the fx rates", "done fx")])
        self.start("A", "one", "t1")
        self.start("B", "two", "t2")
        self.assertEqual([s["session"] for s in self.h.view("A")["sessions"]], ["one"])
        self.assertEqual([s["session"] for s in self.h.view("B")["sessions"]], ["two"])
        self.h.run("A", "one")
        self.assertIn("fix the web rule", self.asked[0])
        self.assertNotIn("fx", self.asked[0])

    def test_due_when_quiet_or_ended_and_only_with_news(self):
        self.talk("one", [("go", "ok")], at=NOW - 60)
        self.start("A", "one", "t1")
        self.assertEqual(self.h.due(), [])  # answered a minute ago
        self.live["t1"] = None
        self.assertEqual(self.h.due(), [("A", "one")])  # its program ended
        self.live["t1"] = {"session": "next", "state": "idle"}
        self.assertEqual(self.h.due(), [("A", "one")])  # another session took the terminal
        self.h.run("A", "one")
        self.assertEqual(self.h.due(), [])
        self.talk("one", [("more", "ok")], at=NOW + 100)
        self.live["t1"] = {"session": "one", "state": "idle"}
        self.clock = NOW + 160
        self.assertEqual(self.h.due(), [])  # news, but only a minute old
        self.clock = NOW + 3700
        self.assertEqual(self.h.due(), [("A", "one")])  # news, quiet for an hour
        self.live["t1"]["state"] = "working"
        self.assertEqual(self.h.due(), [])

    def test_nothing_is_ended_when_herdr_core_does_not_answer(self):
        self.talk("one", [("go", "ok")], at=NOW - 60)
        self.start("A", "one", "t1")
        self.live["t1"] = fh.UNKNOWN
        self.assertEqual(self.h.due(), [])

    def test_history_follows_the_switch_and_the_tag(self):
        self.assertTrue(fh.history_on({"tag": "poc"}))
        self.assertFalse(fh.history_on({"tag": "review"}))
        self.assertFalse(fh.history_on({}))
        self.assertTrue(fh.history_on({"tag": "review", "hist": True}))
        # The person's own tags: only the ones whose switch is on.
        saved = [{"id": "bug", "history": True}, {"id": "card", "history": False}, "x", {"id": 3, "history": True}]
        self.assertEqual(fh.history_tags(saved), {"bug"})
        self.assertEqual(fh.history_tags(None), {"card", "poc"})
        self.assertTrue(fh.history_on({"tag": "bug"}, {"bug"}))
        self.assertFalse(fh.history_on({"tag": "card"}, {"bug"}))
        self.assertTrue(fh.history_on({"tag": "card", "hist": True}, {"bug"}))
        self.talk("one", [("go", "ok")])
        self.start("A", "one", "t1")
        self.h.run("A", "one")
        self.talk("one", [("more", "ok")])
        self.records["A"]["hist"] = False
        self.assertEqual(self.h.due(), [])
        self.assertEqual(self.h.view("A")["sessions"][0]["summary"]["finished"], "f")

    def test_history_outlives_its_space_and_comes_back_with_the_card(self):
        self.talk("one", [("go", "ok")])
        self.start("A", "one", "t1")
        del self.records["A"]
        self.live["t1"] = None
        self.assertEqual(self.h.due(), [("A", "one")])  # still summarized after the space closed
        self.h.run("A", "one")
        self.records["C"] = {"tag": "card", "card": "111"}
        got = self.h.view("C")["sessions"]
        self.assertEqual([(s["session"], s["other"]) for s in got], [("one", "Space A")])
        self.assertEqual(self.h.view("B")["sessions"], [])

    def test_failure_keeps_the_last_summary_says_why_and_is_not_retried_alone(self):
        self.talk("one", [("go", "ok")])
        self.start("A", "one", "t1")
        self.h.run("A", "one")
        self.talk("one", [("more", "ok")])
        self.answer = RuntimeError("model unavailable")
        self.assertFalse(self.h.run("A", "one"))
        one = self.h.view("A")["sessions"][0]
        self.assertEqual((one["summary"]["finished"], one["error"]), ("f", "model unavailable"))
        self.assertEqual(self.h.due(), [])

    def test_secrets_do_not_reach_the_model(self):
        self.talk("one", [("password is hunter2", "saved hunter2")])
        self.start("A", "one", "t1")
        self.h.run("A", "one")
        self.assertNotIn("hunter2", self.asked[0])

    def test_decisions_written_to_ai_memory_are_linked_and_the_others_marked(self):
        call = lambda path: {"name": "mcp_call_tool", "arguments": {"server_name": "ai-memory", "tool_name": "memory_write_page", "arguments": {"path": path, "body": "# Keep the old rule\n\nbody"}}}
        self.talk("one", [("go", "ok")], tools=[call("decisions/keep.md"), call("decisions/keep.md"), call("notes/x.md")])
        self.start("A", "one", "t1")
        self.h.run("A", "one")
        self.assertEqual(self.h.view("A")["sessions"][0]["summary"]["decisions"], [
            {"text": "Keep the old rule", "src": "ai-memory", "path": "decisions/keep.md"},
            {"text": "model decision", "src": "session"}])

    def test_a_long_session_keeps_its_start_and_its_end(self):
        text = self.h.conversation([("p%d" % i, "r" * 1500) for i in range(200)])
        self.assertLessEqual(len(text), fh.TALK_CHARS + 200)
        self.assertIn("p0", text)
        self.assertIn("p199", text)
        self.assertIn("turns left out", text)


class ClaudeTest(Base):
    """Sessions of the Claude desktop app reach a space through the card they name."""

    def setUp(self):
        super().setUp()
        self.claude = os.path.join(self.dir.name, "claude")
        self.h.claude = self.claude

    def write(self, session, requests, at=OLD, tools=()):
        folder = os.path.join(self.claude, "-repo")
        os.makedirs(folder, exist_ok=True)
        stamp = lambda s: time.strftime("%Y-%m-%dT%H:%M:%S.000Z", time.gmtime(s))
        path = os.path.join(folder, session + ".jsonl")
        with open(path, "a") as out:
            line = lambda **d: out.write(json.dumps(dict(d, sessionId=session)) + "\n")
            line(type="custom-title", customTitle="Named by Claude")
            for i, (request, reply) in enumerate(requests):
                line(type="user", isSidechain=False, timestamp=stamp(at + i * 10), message={"role": "user", "content": request})
                line(type="user", isSidechain=False, timestamp=stamp(at + i * 10 + 1), message={"role": "user", "content": [{"type": "tool_result", "content": "see m-555555555"}]})
                line(type="assistant", isSidechain=True, timestamp=stamp(at + i * 10 + 2), message={"role": "assistant", "content": [{"type": "text", "text": "subagent chatter"}]})
                line(type="assistant", isSidechain=False, timestamp=stamp(at + i * 10 + 3), message={"role": "assistant", "content": [{"type": "text", "text": reply}, *tools]})
            line(type="mode", mode="x")
        os.utime(path, (at + 100, at + 100))

    def ids(self, space):
        return [(s["session"], s["app"]) for s in self.h.view(space)["sessions"]]

    def test_only_the_first_card_the_person_names_counts(self):
        self.records = {"A": {"tag": "card", "card": "111111111"}, "B": {"tag": "card", "card": "222222222"}}
        self.write("c1", [("hi", "ok"), ("look at https://x.monday.com/boards/1/pulses/111111111 and m-222222222", "ok")])
        self.write("c2", [("about m-id 222222222", "ok")])
        self.write("c3", [("no card here", "ok")])
        self.write("c4", [("<command-name>m-111111111</command-name>", "ok"), ("[Request interrupted by user] m-111111111", "ok")])
        self.assertEqual(self.ids("A"), [("c1", "claude")])
        self.assertEqual(self.ids("B"), [("c2", "claude")])

    def test_due_when_quiet_with_news_and_history_on(self):
        self.records = {"A": {"tag": "card", "card": "111111111"}}
        self.write("c1", [("m-111111111", "ok")], at=NOW - 60)
        self.assertEqual(self.h.due(), [])
        self.clock = NOW + 3600
        self.assertEqual(self.h.due(), [("claude", "c1")])
        self.records["A"]["hist"] = False
        self.assertEqual(self.h.due(), [])
        self.records["A"]["hist"] = True
        self.assertTrue(self.h.run("claude", "c1"))
        self.assertEqual(self.h.due(), [])
        self.write("c1", [("more", "ok")], at=NOW + 3600)
        self.assertEqual(self.h.due(), [])
        self.clock = NOW + 9000
        self.assertEqual(self.h.due(), [("claude", "c1")])

    def test_a_scheduled_task_is_a_request_of_the_person_who_wrote_it(self):
        self.records = {"A": {"tag": "card", "card": "111111111"}}
        self.write("c1", [('<scheduled-task name="backlog" file="/x/SKILL.md">Card m-111111111. Do the backlog.</scheduled-task>', "done")])
        self.assertEqual(self.ids("A"), [("c1", "claude")])
        self.assertEqual(self.h.turns("claude", "c1")[0], [("Card m-111111111. Do the backlog.", "done")])

    def test_old_sessions_are_left_out(self):
        self.records = {"A": {"tag": "card", "card": "111111111"}}
        self.write("c1", [("m-111111111", "ok")], at=NOW - 20 * 86400)
        self.assertEqual(self.ids("A"), [])

    def test_the_summary_reads_the_main_conversation_and_links_its_decisions(self):
        self.records = {"A": {"tag": "card", "card": "111111111"}}
        page = {"type": "tool_use", "name": "mcp__ai-memory__memory_write_page", "input": {"path": "gotchas/x.md", "body": "# Mind the gap"}}
        self.write("c1", [("fix m-111111111, password hunter2", "fixed it")], tools=[page])
        self.assertTrue(self.h.run("claude", "c1"))
        self.assertIn("fixed it", self.asked[0])
        self.assertNotIn("subagent chatter", self.asked[0])
        self.assertNotIn("hunter2", self.asked[0])
        one = self.h.view("A")["sessions"][0]
        self.assertEqual(one["summary"]["decisions"][0], {"text": "Mind the gap", "src": "ai-memory", "path": "gotchas/x.md"})
        self.assertEqual((one["title"], one["prompts"]), ("Named by Claude", 1))


    def test_a_claude_session_in_a_terminal_is_read_from_its_own_transcript(self):
        self.write("cc", [("m-111111111 fix it", "fixed")])
        self.records["A"]["card"] = self.records["B"]["card"] = "111111111"
        self.h.record("A", "Space A", "t1", "cc", "claude")
        self.live["t1"] = {"session": "cc", "state": "idle"}
        self.assertEqual(self.ids("A"), [("cc", "claude")])
        self.assertEqual(self.ids("B"), [("cc", "claude")])
        self.assertEqual(self.h.view("A")["sessions"][0]["prompts"], 1)
        self.h.run("A", "cc")
        self.assertIn("m-111111111 fix it", self.asked[0])

    def test_with_no_tracker_a_card_links_nothing(self):
        self.write("desk", [("m-111111111 fix it", "fixed")])
        self.records["A"]["card"] = "111111111"
        self.assertEqual(self.ids("A"), [("desk", "claude")])
        self.h.tracker = self.h.names = None
        self.assertEqual(self.ids("A"), [])

    def test_a_missing_devin_database_and_a_codex_session_break_nothing(self):
        os.remove(self.db)
        self.start("A", "one", "t1")
        self.h.record("A", "Space A", "t2", "cx", "codex")
        self.assertEqual({s["session"] for s in self.h.view("A")["sessions"]}, {"one", "cx"})
        self.assertEqual(list(self.h.due()), [])


if __name__ == "__main__":
    unittest.main()
