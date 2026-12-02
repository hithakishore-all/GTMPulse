#!/usr/bin/env python3
"""Record the GTM Pulse captioned walkthrough (no voice).

Drives the REAL app (live mode on a throwaway Postgres, or offline) with Playwright, one browser context per
persona, and captures frames with the Chrome screencast. Writes frames/, timeline.json and chapters.json to
OUT (default scripts/video/out). Then run encode.py.

  python3 scripts/video/record.py --url http://127.0.0.1:3020 [--chrome /usr/bin/google-chrome]
"""
import argparse
import asyncio
import base64
import json
import time
from pathlib import Path

from playwright.async_api import async_playwright

HERE = Path(__file__).resolve().parent
PERSONAS = {
    "maya": ("Maya Chen", "account executive", "#ff7a1a", "S01"),
    "sam": ("Sam Okafor", "account executive", "#7b61ff", "S04"),
    "jordan": ("Jordan Blake", "sales manager, RevOps view", "#4fb3e8", "S01"),
}
TOTAL = 18
DEMO_URL = "https://claude.ai/artifact/SrWriHdRKHh35g7xcDGRjQ"
CODE_URL = "github.com/hithakishore-all/gtmpulse"


class Rec:
    def __init__(self, out):
        self.out = out
        (out / "frames").mkdir(parents=True, exist_ok=True)
        self.frames, self.segments, self.chapters = [], [], []
        self.t0 = None
        self.n = 0
        self.cdp = None
        self.seg_start = None

    def now(self):
        return time.monotonic() - self.t0

    async def start(self, context, page):
        if self.t0 is None:
            self.t0 = time.monotonic()
        self.cdp = await context.new_cdp_session(page)
        cdp = self.cdp

        def on_frame(p):
            self.n += 1
            f = self.out / "frames" / f"{self.n:06d}.jpg"
            f.write_bytes(base64.b64decode(p["data"]))
            self.frames.append({"file": f.name, "t": self.now()})
            asyncio.ensure_future(cdp.send("Page.screencastFrameAck", {"sessionId": p["sessionId"]}))

        cdp.on("Page.screencastFrame", on_frame)
        await cdp.send("Page.startScreencast", {"format": "jpeg", "quality": 92, "maxWidth": 1280, "maxHeight": 800})
        self.seg_start = self.now()

    async def stop(self):
        if self.cdp:
            await self.cdp.send("Page.stopScreencast")
            self.segments.append({"start": self.seg_start, "end": self.now()})
            self.cdp = None

    def chapter(self, title, persona):
        self.chapters.append({"t": round(self.now(), 2), "title": title, "persona": persona})

    def save(self):
        (self.out / "timeline.json").write_text(json.dumps({"frames": self.frames, "segments": self.segments}, indent=0))
        (self.out / "chapters.json").write_text(json.dumps(self.chapters, indent=1))


async def main():
    ap = argparse.ArgumentParser()
    ap.add_argument("--url", required=True)
    ap.add_argument("--chrome", default="/usr/bin/google-chrome")
    ap.add_argument("--out", default=str(HERE / "out"))
    a = ap.parse_args()
    out = Path(a.out)
    rec = Rec(out)
    overlay = (HERE / "overlay.js").read_text()

    async with async_playwright() as pw:
        browser = await pw.chromium.launch(executable_path=a.chrome, args=["--no-sandbox"])

        async def persona_page(key):
            ctx = await browser.new_context(viewport={"width": 1280, "height": 800}, device_scale_factor=1)
            seller = PERSONAS[key][3]
            await ctx.add_init_script(f"try{{localStorage.setItem('pulse.viewAs','{seller}')}}catch(e){{}}")
            await ctx.add_init_script(overlay)
            pg = await ctx.new_page()
            await pg.goto(a.url + "/#inbox", wait_until="networkidle")
            await pg.wait_for_selector("#detail h2")
            await pg.wait_for_timeout(600)
            return ctx, pg

        step = {"n": 0}
        cur = {"page": None}

        async def cap(persona, title, body, chapter=True):
            p = cur["page"]
            step["n"] += 1
            name, role, color, _ = PERSONAS[persona]
            k = f"{step['n']:02d} / {TOTAL} · {name} · {role}"
            await p.evaluate("([k,t,b,c]) => window.__fw.cap(k,t,b,c)", [k, title, body, color])
            if chapter:
                rec.chapter(title, name)
            await p.wait_for_timeout(500)

        async def to(loc, inset=None):
            p = cur["page"]
            await loc.scroll_into_view_if_needed()
            b = await loc.bounding_box()
            x = b["x"] + (min(60, b["width"] / 2) if inset or b["width"] > 400 else b["width"] / 2)
            y = b["y"] + b["height"] / 2
            await p.evaluate("([x,y]) => window.__fw.cur(x,y)", [x, y])
            await p.wait_for_timeout(850)
            return x, y

        async def click(loc):
            p = cur["page"]
            x, y = await to(loc)
            await p.evaluate("([x,y]) => window.__fw.ripple(x,y)", [x, y])
            await p.wait_for_timeout(250)
            await loc.click()
            await p.wait_for_load_state("networkidle")
            await p.wait_for_timeout(900)

        async def show(loc, label, secs, top=96, max_h=None):
            p = cur["page"]
            await loc.evaluate("(el, top) => { const r = el.getBoundingClientRect(); window.scrollBy({top: r.top - top, behavior: 'smooth'}); }", top)
            await p.wait_for_timeout(800)
            b = await loc.bounding_box()
            h = min(b["height"], max_h or (800 - b["y"] - 24))
            await p.evaluate("([x,y,w,h,l]) => window.__fw.hl(x,y,w,h,l)", [b["x"], b["y"], b["width"], h, label])
            await p.wait_for_timeout(int(secs * 1000))

        async def nohl():
            await cur["page"].evaluate("window.__fw.nohl()")

        async def scroll_top():
            await cur["page"].evaluate("window.scrollTo({top: 0, behavior: 'smooth'})")
            await cur["page"].wait_for_timeout(700)

        # ------------------------------------------------------------ Maya
        mctx, maya = await persona_page("maya")
        cur["page"] = maya
        await rec.start(mctx, maya)
        await maya.evaluate("""(h) => window.__fw.card(h)""",
            '<div class="fw-logo"><svg viewBox="0 0 34 34" width="44" height="44"><rect width="34" height="34" rx="9" fill="#10223a"/><path d="M4 19h6l3-8 4 15 4-11 2 4h7" fill="none" stroke="#ff7a1a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>GTM Pulse</div>'
            '<h1>Everyone counts usage.<br>GTM Pulse traces the recommendation to the buyer\'s reply.</h1>'
            '<p>Did the seller act on the AI recommendation, what did the buyer say back, and did anything move? Across Account Focus, Buying Group Intelligence, GTM Orbit and SalesLore.</p>'
            '<div class="fw-small">No sound · all companies, people and numbers are fictional</div>')
        rec.chapter("GTM Pulse in one line", "Title")
        await maya.wait_for_timeout(6500)
        await maya.evaluate("window.__fw.nocard()")
        await maya.wait_for_timeout(700)

        await cap("maya", "The pulse of every buyer reply", "Each beat is a reply to outreach the toolkit recommended: up for buying intent, down for not now.")
        await show(maya.locator(".stripwrap"), "8 weeks · 6 signal classes", 4.5, top=40)
        await nohl(); await scroll_top()

        await cap("maya", "Replies land as an inbox, not a score", "Maya sees what buyers said and what needs her decision, newest first.")
        await show(maya.locator("#list"), "Awaiting a decision", 3.5, top=150, max_h=560)
        await nohl()
        await click(maya.locator(".item", has_text="Northwind Logistics"))

        await cap("maya", "The buyer's own words, highlighted", "Budget opens next quarter, and the VP of Operations should join. Every claim points back to a sentence.")
        await show(maya.locator("#detail blockquote"), "Evidence · EV-REPLY-RP0068", 5)
        await cap("maya", "Two signals in one reply", "High intent with future budget timing and a new stakeholder: four fields, each backed by a quote.")
        await show(maya.locator("#detail .cols > div").first, "4 quoted fields", 5)
        await cap("maya", "Six stages, one trace", "Capture, classify, validate and recommend are done. Approve waits on the account owner.")
        await show(maya.locator("#rail"), "Approve · waiting on owner", 4)
        await nohl()

        await cap("maya", "Approving sends a hand-off, not an email", "Adding the VP goes to Buying Group Intelligence. Pulse never contacts the buyer.")
        act2 = maya.locator(".act", has_text="Add VP of Operations")
        await show(act2, "→ Buying Group Intelligence", 2.2, top=200)
        await nohl()
        await click(act2.locator("button[data-do=approved]"))
        await show(maya.locator(".act", has_text="Add VP of Operations"), "Hand-off H-SG-RP0068-A2", 3.5, top=200)
        await nohl()

        await cap("maya", "Edit, then approve", "Maya rewrites the meeting action in her own words. The edit is what gets handed to GTM Orbit.")
        act1 = maya.locator(".act", has_text="Schedule the meeting")
        await click(act1.locator("button[data-do=edit]"))
        inp = act1.locator(".editor input")
        await inp.fill("")
        await inp.press_sequentially("Book 45 minutes with Elena and the VP of Operations", delay=45)
        await maya.wait_for_timeout(400)
        await click(act1.locator("button[data-do=edited]"))
        await show(maya.locator(".act", has_text="Book 45 minutes"), "Edited · hand-off to GTM Orbit", 3.5, top=200)
        await nohl(); await scroll_top()

        await cap("maya", "It rejects claims the buyer never made", "A draft said budget was confirmed. The buyer said maybe, if budget frees up. The validator struck it and retried.")
        await click(maya.locator(".item", has_text="Solano Energy"))
        await show(maya.locator("#detail .vlog"), "Validator · attempt 2", 5.5, top=160)
        await nohl(); await scroll_top()

        await cap("maya", "Silence is not a no", "Four opens and no reply is insufficient evidence. It goes to human review, never to a negative score.")
        await click(maya.locator(".item", has_text="Arbor Labs"))
        await show(maya.locator("#detail blockquote"), "Insufficient evidence · 50%", 4.5)
        await nohl(); await scroll_top()

        await cap("maya", "Only the owner can approve", "Halcyon Health belongs to Sam. Maya can read the signal, but the buttons stay locked.")
        await click(maya.locator(".item", has_text="Halcyon Health"))
        await show(maya.locator("#detail .owner"), "Owner rule", 4, top=260)
        await nohl()
        await maya.evaluate("window.__fw.nocap()")
        await rec.stop()

        # ------------------------------------------------------------ Sam
        sctx, sam = await persona_page("sam")
        cur["page"] = sam
        await rec.start(sctx, sam)
        await cap("sam", "Sam books the demo the buyer asked for", "As the owner, Sam approves: the meeting goes to GTM Orbit and the CISO joins the buying group.")
        await click(sam.locator(".item", has_text="Halcyon Health"))
        a1 = sam.locator(".act", has_text="Schedule the meeting")
        await show(a1, "Owner: Sam Okafor", 2.2, top=200)
        await nohl()
        await click(a1.locator("button[data-do=approved]"))
        a2 = sam.locator(".act", has_text="Add CISO")
        await click(a2.locator("button[data-do=approved]"))
        await show(sam.locator("#detail .actions"), "2 hand-offs", 3.5, top=200)
        await nohl()
        await sam.evaluate("window.__fw.nocap()")
        await rec.stop()

        # ------------------------------------------------------------ Jordan
        jctx, jor = await persona_page("jordan")
        cur["page"] = jor
        await rec.start(jctx, jor)
        await cap("jordan", "Generated is not adopted", "Jordan's adoption view counts a recommendation only when it is sent. The funnel shows where each one stops.")
        await click(jor.locator("nav.tabs a[data-tab=adoption]"))
        await show(jor.locator("#adoption .funnel"), "Viewed → meeting", 5, top=150)
        await cap("jordan", "Overrides come with reasons", "The top reason is a contact who left the company: a data fix for BGI, not a coaching problem.")
        await show(jor.locator("#adoption .two > div").nth(1), "Why sellers override", 4.5, top=150)
        await nohl(); await scroll_top()

        await cap("jordan", "Six classes, not a sentiment score", "Replies to Pulse-tracked outreach carry buying intent far more often than the holdout's.")
        await click(jor.locator("nav.tabs a[data-tab=signals]"))
        await show(jor.locator("#signals .two").first.locator("> div").first, "Pulse vs holdout", 5, top=150)
        await cap("jordan", "Quality, stated honestly", "Precision is measured on hand-labeled replies, and the page says these synthetic scores are a ceiling.")
        await show(jor.locator("#signals .two").first.locator("> div").nth(1), "Precision · recall", 4.5, top=150)
        await nohl(); await scroll_top()

        await cap("jordan", "Influenced is not attributable", "18 meetings followed recommendations. Only about 2 beat what the holdout predicts, and the page says so.")
        await click(jor.locator("nav.tabs a[data-tab=impact]"))
        await show(jor.locator("#impact .ladder"), "Assisted · influenced · attributable", 5.5, top=150)
        await cap("jordan", "ROI, worked out line by line", "Only time saved counts as verified benefit. Pipeline is shown but not counted until it closes.")
        await show(jor.locator("#impact table.sum"), "Net ROI on verified benefit", 5, top=150)
        await nohl(); await scroll_top()

        await cap("jordan", "Every decision is on the record", "The hand-offs from Maya and Sam, and the audit trail behind every number, stored append-only in Postgres.")
        await click(jor.locator("nav.tabs a[data-tab=how]"))
        await show(jor.locator("#how .two > div").first, "4 hand-offs", 5, top=150)
        await nohl()
        await jor.evaluate("window.__fw.nocap()")
        await jor.evaluate("""(h) => window.__fw.card(h)""",
            '<div class="fw-logo"><svg viewBox="0 0 34 34" width="44" height="44"><rect width="34" height="34" rx="9" fill="#10223a"/><path d="M4 19h6l3-8 4 15 4-11 2 4h7" fill="none" stroke="#ff7a1a" stroke-width="2.6" stroke-linecap="round" stroke-linejoin="round"/></svg>GTM Pulse</div>'
            '<h1>Adoption you can prove, in the buyer\'s own words.</h1>'
            f'<p>Try the live demo: {DEMO_URL}</p><p>Code, setup guides and tests: {CODE_URL}</p>'
            '<div class="fw-small">Postgres · Node.js · Slack · Salesforce optional · Apache 2.0 · fictional data</div>')
        rec.chapter("Try it yourself", "Closing")
        await jor.wait_for_timeout(6000)
        await rec.stop()
        rec.save()
        await browser.close()
    print(f"recorded {len(rec.frames)} frames, {len(rec.chapters)} chapters, {rec.segments[-1]['end']:.1f}s")


if __name__ == "__main__":
    asyncio.run(main())
