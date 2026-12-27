"""Builds the grounded-chat README graphics into .github/readme/.

Uses the brand-neutral pieces in kit.py with the janportfolio theme, and adds
what only this repo has: a hero whose chat card shows the figure guard at
work, and the path one turn takes. The card's words come from the scripted
conversation in examples/grounded-kb, and the build stops if they differ.

Run from the repo root:
    pip install -r scripts/readme-kit/requirements.txt
    python3 scripts/readme-kit/build_grounded_chat.py
"""

import os
import re
import sys

sys.path.insert(0, os.path.dirname(os.path.abspath(__file__)))

import kit  # noqa: E402

ROOT = os.path.abspath(os.path.join(os.path.dirname(__file__), "..", ".."))
OUT = os.path.join(ROOT, ".github", "readme")
EXAMPLE = os.path.join(ROOT, "examples", "grounded-kb")
T = kit.Theme(os.path.join(os.path.dirname(__file__), "themes", "janportfolio.json"), ROOT)
NAVY = "#072D59"

# The coral dot lands once, with the only squash the system allows. Then the
# two figures the guard replaced are struck through.
GLIDE = "cubic-bezier(.2,.8,.2,1)"
HERO_CSS = (
    ".dot{transform-box:fill-box;transform-origin:50% 100%;"
    f"animation:drop 320ms {GLIDE} 600ms backwards}}"
    "@keyframes drop{0%{transform:translateY(-56px)}70%{transform:translateY(0) scale(1.15,.85)}100%{transform:none}}"
    ".strike{transform-box:fill-box;transform-origin:0 50%;"
    f"animation:strike 320ms {GLIDE} 1100ms backwards}}"
    "@keyframes strike{0%{transform:scaleX(0)}100%{transform:none}}"
    + kit.REDUCED_MOTION
)

# Stroke icons in the portfolio's style: 24 grid, 1.9 stroke, round caps.
ICONS = {
    "chat": '<path d="M4 5.5h16v10H9l-5 4z"/>',
    "model": '<path d="M12 3.5l2.2 6.3 6.3 2.2-6.3 2.2L12 20.5l-2.2-6.3L3.5 12l6.3-2.2z"/>',
    "tool": '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.500 6v12c0 1.500 3.400 2.800 7.500 2.800s7.500-1.300 7.500-2.800V6M4.500 12c0 1.500 3.400 2.800 7.500 2.800s7.500-1.300 7.500-2.800"/>',
    "guard": '<path d="M12 3l7.5 3v5.500c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
    "judge": '<path d="M12 4v16M7 20h10M5 7h14M5 7l-2.500 6.500h5zM19 7l-2.500 6.500h5z"/>',
    "code": '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
    "tag": '<path d="M4 4h8l8 8-8 8-8-8z"/><path d="M8.500 8.500h.01"/>',
    "pages": '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
}

QUESTION_1 = "Harbour Mist please"
REPLY_1 = "Harbour Mist: 2 tsp green tea, 1 tsp mint, 250 ml water; steep 3 minutes."
QUESTION_2 = "how much for a big pot, roughly?"
REPLY_2 = "Roughly a measure I can't confirm and a measure I can't confirm, I would guess."
DRAFT_2 = "Roughly 300 ml and 4 tsp, I would guess."


def check_example():
    """Stops the build when the card would show words the example no longer says."""
    with open(os.path.join(EXAMPLE, "scripts", "conversation.ts"), encoding="utf-8") as f:
        script = f.read()
    with open(os.path.join(EXAMPLE, "src", "dummy.ts"), encoding="utf-8") as f:
        dummy = f.read()
    for said, source in [(QUESTION_1, script), (REPLY_1, script), (QUESTION_2, script), (REPLY_2, script), (DRAFT_2, dummy)]:
        if said not in source:
            raise SystemExit(f"The hero quotes a line examples/grounded-kb no longer says: {said}")


def icon_svg(name, colour, size=24, stroke=1.9):
    return (
        f'<svg width="{size}" height="{size}" viewBox="0 0 24 24" fill="none" stroke="{colour}" '
        f'stroke-width="{stroke}" stroke-linecap="round" stroke-linejoin="round">{ICONS[name]}</svg>'
    )


def logo_full(mode, x, y, height):
    """The full logo; in dark mode the tile goes to the seal blue and the wordmark to light ink."""
    svg = kit.embed(T.asset("logo-full"), x, y, height=height)
    if mode == "dark":
        p = T.palette("dark")
        svg = svg.replace(f'<rect width="1000" height="1000" rx="220" fill="{NAVY}"', f'<rect width="1000" height="1000" rx="220" fill="{p["seal"]}"', 1)
        svg = re.sub(f'fill="{NAVY}"', f'fill="{p["ink"]}"', svg)
    return svg


def tile_bar(mode, W, y=24):
    """The portfolio's menu bar: the logo tile, and the repo's name in the coral tile."""
    p = T.palette(mode)
    label = kit.Text(T, 600, 14, -0.01)
    edge = "rgba(7,45,89,.13)" if mode == "light" else "rgba(232,244,252,.16)"
    body = f'<rect x="24" y="{y}" width="190" height="56" rx="12" fill="{p["surface"]}" stroke="{edge}"/>'
    body += logo_full(mode, 40, y + 14, 28)
    w = label.width("grounded-chat") + 44
    x = W - 24 - w
    body += f'<rect x="{x:.1f}" y="{y}" width="{w:.1f}" height="56" rx="12" fill="{p["brand"]}"/>'
    body += label.path("grounded-chat", x + 14, y + 42, p["on-brand"])
    return body


def hero(mode):
    p = T.palette(mode)
    W, H = 1280, 640
    kicker = kit.Text(T, 400, 17)
    display = kit.Text(T, 600, 68, -0.035)
    strong = kit.Text(T, 600, 24, -0.02)
    small = kit.Text(T, 400, 15)
    sub = kit.Text(T, 400, 19)
    body = f'<defs><clipPath id="h"><rect width="{W}" height="{H}" rx="28"/></clipPath></defs><g clip-path="url(#h)">'
    body += f'<rect width="{W}" height="{H}" fill="{p["surface"]}"/>'
    body += tile_bar(mode, W)
    body += kicker.path("A TypeScript SDK for grounded chat", 64, 172, p["ink-muted"])
    lines = ["The model writes.", "The numbers come", "from your tools"]
    y = 248
    for line in lines:
        body += display.path(line, 60, y, p["ink"])
        y += 72
    r = 8
    end = 60 + display.width(lines[-1])
    body += f'<circle class="dot" cx="{end + 5 + r:.1f}" cy="{y - 72 - r:.1f}" r="{r}" fill="{p["brand"]}"/>'
    sy = y + 2
    for line in sub.wrap("If the model writes a price or a measure that none of your tools returned, "
                         "the guard replaces it while the reply streams.", 610):
        body += sub.path(line, 62, sy, p["ink-body"])
        sy += 29
    fx, fy = 62, sy + 44
    for value, text in [("Guard", "checks every streamed piece"), ("Judge", "grades replies on your rules"), ("Evals", "score a labelled set")]:
        body += strong.path(value, fx, fy, p["ink"])
        body += small.path(text, fx, fy + 26, p["ink-muted"])
        fx += 226
    body += chat_card(mode, 800, 134)
    body += "</g>"
    title = ("grounded-chat, by Jan Haecker. A TypeScript SDK for grounded chat. The model writes. The numbers come from your tools. "
             "If the model writes a price or a measure that none of your tools returned, the guard replaces it while the reply streams. "
             f"In the example chat, the user asks: {QUESTION_1}. The reply: {REPLY_1} "
             f"The user asks: {QUESTION_2} The reader sees: {REPLY_2} "
             "The model had written 300 ml and 4 tsp, and no tool returned them.")
    kit.write(OUT, f"hero-{mode}.svg", kit.document(W, H, body, title, HERO_CSS))


def bubble(p, text, right, y):
    q = kit.Text(T, 400, 15)
    w = q.width(text) + 32
    x = right - w
    return (f'<rect x="{x:.1f}" y="{y}" width="{w:.1f}" height="42" rx="14" fill="{p["seal"]}"/>'
            + q.path(text, x + 16, y + 26, p["on-seal"]))


def chat_card(mode, x, y):
    """Two turns of the tea example: one the tools answered, one the guard caught."""
    p = T.palette(mode)
    w, h, pad = 432, 452, 24
    left, right = x + pad, x + w - pad
    cap = kit.Text(T, 600, 15, -0.01)
    a = kit.Text(T, 400, 17)
    meta = kit.Text(T, 400, 13)
    note = kit.Text(T, 400, 15)
    fig = kit.Text(T, 600, 15)
    body = f'<rect x="{x}" y="{y}" width="{w}" height="{h}" rx="24" fill="{p["card"]}" stroke="{p["line"]}"/>'
    body += f'<rect x="{left}" y="{y + 24}" width="32" height="32" rx="9" fill="{p["seal"]}"/>'
    body += f'<g transform="translate({left + 6} {y + 30}) scale(.85)">{icon_svg("chat", p["on-seal"], stroke=2.1)}</g>'
    body += cap.path("The tea example in this repo", left + 44, y + 45, p["ink"])

    body += bubble(p, QUESTION_1, right, y + 76)
    ty = y + 148
    lines = a.wrap(REPLY_1.rstrip("."), w - 2 * pad)
    for i, line in enumerate(lines):
        body += a.path(line, left, ty + i * 27, p["ink"])
    ty += (len(lines) - 1) * 27
    body += f'<circle cx="{left + a.width(lines[-1]) + 6:.1f}" cy="{ty - 3}" r="3.5" fill="{p["brand"]}"/>'
    body += meta.path("Every figure came from lookup_recipe", left, ty + 28, p["ink-muted"])

    by = ty + 50
    body += bubble(p, QUESTION_2, right, by)
    ty = by + 72
    lines = a.wrap(REPLY_2, w - 2 * pad)
    for i, line in enumerate(lines):
        body += a.path(line, left, ty + i * 27, p["ink"])

    body += f'<rect x="{left}" y="{y + h - 88}" width="{w - 2 * pad}" height="1" fill="{p["line"]}"/>'
    ny, nx = y + h - 56, left
    for text, struck in [("The model wrote ", False), ("300 ml", True), (" and ", False), ("4 tsp", True)]:
        t = fig if struck else note
        tw = t.width(text)
        body += t.path(text, nx, ny, p["brand-text"] if struck else p["ink-body"])
        if struck:
            body += f'<rect class="strike" x="{nx - 1:.1f}" y="{ny - 6}" width="{tw + 2:.1f}" height="1.75" fill="{p["brand-text"]}"/>'
        nx += tw
    body += note.path("No tool returned them, so the guard replaced both.", left, ny + 26, p["ink-body"])
    return body


def pill(mode, label, tone, ic):
    """A quiet status pill with an icon and a word: this system has no status palette."""
    p = T.palette(mode)
    text = kit.Text(T, 600, 13, 0)
    w = round(8 + 16 + 6 + text.width(label) + 10 + 0.5)
    fg = p[tone]
    body = f'<rect width="{w}" height="28" rx="14" fill="{p[tone + "-tint"]}"/>'
    body += f'<g transform="translate(8 6)">{icon_svg(ic, fg, 16, 2)}</g>'
    body += text.path(label, 30, 18.5, fg)
    return body, w


def badges(mode):
    items = [("Before 1.0, pin an exact version", "info", "tag"), ("TypeScript, ESM", "inactive", "code"), ("React 19 optional", "inactive", "pages")]
    x, parts = 0, []
    for label, tone, ic in items:
        svg, w = pill(mode, label, tone, ic)
        parts.append(f'<svg x="{x}" y="0" width="{w}" height="28">{svg}</svg>')
        x += w + 8
    title = ". ".join(label for label, _, _ in items) + "."
    kit.write(OUT, f"badges-{mode}.svg", kit.document(x - 8, 28, "".join(parts), title))


def turn_path(mode):
    """One turn: the model and the tools in a loop, then the guard, then the reply."""
    p = T.palette(mode)
    gap = 72
    word = kit.Text(T, 400, 14)

    def arrow(x, y1, y2):
        s = 1 if y2 > y1 else -1
        return (f'<path d="M{x} {y1}V{y2}M{x - 6} {y2 - 6 * s}L{x} {y2}L{x + 6} {y2 - 6 * s}" fill="none" stroke="{p["ink-muted"]}" '
                'stroke-width="1.75" stroke-linecap="square" stroke-linejoin="miter"/>')

    def marks(node, x, y, w, h, _mode):
        if node["id"] == "reply":
            tw = kit.Text(T, 600, 20, -0.015).width(node["title"])
            return f'<circle cx="{x + 20 + tw + 6:.1f}" cy="{y + 74}" r="4" fill="{p["brand"]}"/>'
        if node["id"] == "model":
            top, bottom = y + h + 6, y + h + gap - 6
            out = arrow(x + 90, top, bottom) + arrow(x + 150, bottom, top)
            out += word.path("calls", x + 78, y + h + gap / 2 + 5, p["ink-muted"], anchor="end")
            return out + word.path("figures", x + 162, y + h + gap / 2 + 5, p["ink-muted"])
        return ""

    files = {}
    for name in ("chat", "model", "tool", "guard", "pages"):
        files[name] = os.path.join(OUT, f"{name}-flow.svg")
        kit.write(OUT, f"{name}-flow.svg", kit.document(24, 24, icon_svg(name, "#241E1A"), name))
    columns = [
        [{"id": "q", "icon": files["chat"], "title": "A user asks", "body": "Message cap and token budget are checked first."}],
        [{"id": "model", "icon": files["model"], "title": "The model", "body": "Gemini, or any model behind your own adapter."},
         {"id": "tools", "icon": files["tool"], "title": "Your tools", "body": "Return facts, and the figures a reply may state."}],
        [{"id": "guard", "icon": files["guard"], "title": "The figure guard", "body": "Replaces a figure no tool returned."}],
        [{"id": "reply", "tone": "loud", "icon": files["pages"], "title": "The reply", "body": "Stored exactly as the reader saw it."}],
    ]
    svg = kit.flow(T, mode, columns, [("q", "model"), ("model", "guard"), ("guard", "reply")], TURN_ALT,
                   card_w=240, gap_y=gap, decorate=marks)
    for path in files.values():
        os.remove(path)
    kit.write(OUT, f"turn-path-{mode}.svg", svg)


TURN_ALT = ("One turn: a user asks, and the message cap and token budget are checked first. The model, Gemini or any model behind "
            "your own adapter, calls your tools, which return facts and the figures a reply may state. The figure guard replaces "
            "a figure no tool returned, and the reply is stored exactly as the reader saw it.")


def icons(mode):
    p = T.palette(mode)
    for name in ("tool", "guard", "judge"):
        kit.write(os.path.join(OUT, "icons"), f"{name}-{mode}.svg", kit.document(32, 32, icon_svg(name, p["ink"], 32), name))


def footer(mode):
    """The full logo, centred: the wordmark's full stop is the coral dot."""
    p = T.palette(mode)
    W, H = 1200, 140
    body = f'<rect x=".5" y=".5" width="{W - 1}" height="{H - 1}" rx="24" fill="{p["card"]}" stroke="{p["line"]}"/>'
    body += logo_full(mode, (W - 5.055 * 48) / 2, (H - 48) / 2, 48)
    kit.write(OUT, f"footer-{mode}.svg", kit.document(W, H, body, "jan haecker."))


if __name__ == "__main__":
    check_example()
    for m in ("light", "dark"):
        hero(m)
        badges(m)
        turn_path(m)
        icons(m)
        footer(m)
    print("wrote", OUT)
