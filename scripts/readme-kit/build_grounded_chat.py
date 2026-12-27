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
CREAM = "#FFF4E2"

# The one moving thing: the two figures the guard replaced are struck through.
# The coral dot that ends the headline stands still.
GLIDE = "cubic-bezier(.2,.8,.2,1)"
HERO_CSS = (
    ".strike{transform-box:fill-box;transform-origin:0 50%;"
    f"animation:strike 320ms {GLIDE} 900ms backwards}}"
    "@keyframes strike{0%{transform:scaleX(0)}100%{transform:none}}"
    + kit.REDUCED_MOTION
)

# Stroke icons in the portfolio's style: 24 grid, 1.9 stroke, round caps.
ICONS = {
    "chat": '<path d="M4 5.5h16v10H9l-5 4z"/>',
    "model": '<path d="M12 3.5l2.2 6.3 6.3 2.2-6.3 2.2L12 20.5l-2.2-6.3L3.5 12l6.3-2.2z"/>',
    "tool": '<ellipse cx="12" cy="6" rx="7.5" ry="2.8"/><path d="M4.500 6v12c0 1.500 3.400 2.800 7.500 2.800s7.500-1.300 7.500-2.800V6M4.500 12c0 1.500 3.400 2.800 7.500 2.800s7.500-1.300 7.500-2.800"/>',
    "guard": '<path d="M12 3l7.5 3v5.500c0 4.500-3 8-7.500 9.500-4.500-1.500-7.500-5-7.500-9.500V6z"/><path d="M8.500 12l2.500 2.500 4.500-5"/>',
    "code": '<path d="M8 8l-4 4 4 4M16 8l4 4-4 4M13.5 5l-3 14"/>',
    "tag": '<path d="M4 4h8l8 8-8 8-8-8z"/><path d="M8.500 8.500h.01"/>',
    "pages": '<rect x="4" y="3" width="16" height="18" rx="2"/><path d="M8 8h8M8 12h8M8 16h5"/>',
}

QUESTION_1 = "Harbour Mist please"
REPLY_1 = "Harbour Mist: 2 tsp green tea, 1 tsp mint, 250 ml water; steep 3 minutes."
QUESTION_2 = "how much for a big pot, roughly?"
REPLY_2 = "Roughly a measure I can't confirm and a measure I can't confirm, I would guess."
DRAFT_2 = "Roughly 300 ml and 4 tsp, I would guess."
PROMISE = "If the model writes a price or a measure that none of your tools returned, the guard replaces it while the reply streams."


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
    """The full logo; on dark grounds the tile is cream with navy letters and the wordmark takes the light ink."""
    svg = kit.embed(T.asset("logo-full"), x, y, height=height)
    if mode == "dark":
        ink = T.palette("dark")["ink"]
        svg = svg.replace(f'fill="{NAVY}"', f'fill="{ink}"')
        svg = svg.replace(f'rx="220" fill="{ink}"', f'rx="220" fill="{CREAM}"', 1)
        svg = svg.replace('fill="#F4F8FB"', f'fill="{NAVY}"', 1)
    return svg


def menu(mode, W, pad, size):
    """The site's menu bar: no boxes, the logo at the left and one coral pill at the right."""
    p = T.palette(mode)
    label = kit.Text(T, 600, size, -0.01)
    w = label.width("grounded-chat") + 44
    body = logo_full(mode, pad, 34, 36)
    body += f'<rect x="{W - pad - w:.1f}" y="30" width="{w:.1f}" height="44" rx="22" fill="{p["brand"]}"/>'
    return body + label.path("grounded-chat", W - pad - w + 22, 52 + size * 0.34, p["on-brand"])


def hero(mode, phone=False):
    """Headline, one sentence and two turns of the tea example. Phones get one column."""
    p = T.palette(mode)
    W, H, pad = (720, 1104, 36) if phone else (1280, 764, 56)
    display = kit.Text(T, 600, 72 if phone else 74, -0.04)
    sub = kit.Text(T, 400, 28 if phone else 24)
    note = kit.Text(T, 400, 22 if phone else 18)
    body = f'<rect width="{W}" height="{H}" rx="28" fill="{p["surface"]}"/>'
    body += menu(mode, W, pad, 20 if phone else 17)
    lines = ["The model writes.", "The numbers come", "from your tools"] if phone else ["The model writes.", "The numbers come from your tools"]
    y, step = (196, 78) if phone else (186, 84)
    for line in lines:
        body += display.path(line, pad - 4, y, p["ink"])
        y += step
    end = pad - 4 + display.width(lines[-1])
    body += f'<circle cx="{end + 15:.1f}" cy="{y - step - 9}" r="9" fill="{p["brand"]}"/>'
    y += -step + (66 if phone else 98)
    for line in sub.wrap(PROMISE, W - 2 * pad if phone else 480):
        body += sub.path(line, pad, y, p["ink-body"])
        y += 40 if phone else 34
    if phone:
        body += chat(mode, pad, y + 8, W - 2 * pad, 24)
        cy = H - 40
    else:
        body += chat(mode, 616, 324, W - 616 - pad, 19)
        cy = H - 62
    body += note.path("The tea example in this repo", pad, cy, p["ink-muted"])
    title = ("grounded-chat, by Jan Haecker. The model writes. The numbers come from your tools. "
             f"{PROMISE} In the tea example in this repo, the user asks: {QUESTION_1}. The reply: {REPLY_1} "
             f"The user asks: {QUESTION_2} The reader sees: {REPLY_2} "
             "The model had written 300 ml and 4 tsp, and no tool returned them.")
    name = f"hero-phone-{mode}.svg" if phone else f"hero-{mode}.svg"
    kit.write(OUT, name, kit.document(W, H, body, title, HERO_CSS))


def chat(mode, x, y, w, size):
    """Two turns: one the tools answered, one the guard caught. Sizes follow the text size."""
    p = T.palette(mode)
    pad, lh, bh = 28, round(size * 1.5), round(size * 2.3)
    left, right = x + pad, x + w - pad
    text = kit.Text(T, 400, size)
    ask = kit.Text(T, 400, size - 1)
    small = kit.Text(T, 400, size - 3)
    fig = kit.Text(T, 600, size - 1)
    parts = []

    def bubble(words, top):
        bw = ask.width(words) + 36
        parts.append(f'<rect x="{right - bw:.1f}" y="{top}" width="{bw:.1f}" height="{bh}" rx="16" fill="{p["seal"]}"/>')
        parts.append(ask.path(words, right - bw + 18, top + bh / 2 + size * 0.34, p["on-seal"]))
        return top + bh + round(size * 1.8)

    def reply(words, base):
        for line in text.wrap(words, w - 2 * pad - 16):
            parts.append(text.path(line, left, base, p["ink"]))
            base += lh
        return base

    base = reply(REPLY_1, bubble(QUESTION_1, y + pad))
    parts.append(small.path("Every figure came from lookup_recipe", left, base, p["ink-muted"]))
    base = reply(REPLY_2, bubble(QUESTION_2, base + round(size * 1.1)))
    base += round(size * 0.7)
    nx = left
    for words, struck in [("The model wrote ", False), ("300 ml", True), (" and ", False), ("4 tsp", True)]:
        t = fig if struck else ask
        tw = t.width(words)
        parts.append(t.path(words, nx, base, p["brand-text"] if struck else p["ink-body"]))
        if struck:
            parts.append(f'<rect class="strike" x="{nx - 1:.1f}" y="{base - size * 0.36:.1f}" width="{tw + 2:.1f}" height="2" fill="{p["brand-text"]}"/>')
        nx += tw
    base += lh
    parts.append(ask.path("No tool returned them, so the guard replaced both.", left, base, p["ink-body"]))
    field = f'<rect x="{x}" y="{y}" width="{w}" height="{base + pad - y}" rx="24" fill="{p["card"]}"/>'
    return field + "".join(parts)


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


def turn_path_phone(mode):
    """The same turn as one column, for narrow screens."""
    p = T.palette(mode)
    head = kit.Text(T, 600, 30, -0.015)
    small = kit.Text(T, 400, 24)
    W, pad, card_h, gap = 720, 28, 150, 44
    steps = [("chat", "A user asks", "Message cap and token budget are checked first."),
             ("model", "The model", "Gemini, or any model behind your own adapter."),
             ("tool", "Your tools", "Return facts, and the figures a reply may state."),
             ("guard", "The figure guard", "Replaces a figure no tool returned."),
             ("pages", "The reply", "Stored exactly as the reader saw it.")]
    H = 2 * pad + len(steps) * card_h + (len(steps) - 1) * gap
    body = f'<rect width="{W}" height="{H}" rx="28" fill="{p["surface"]}"/>'
    for i, (ic, name, words) in enumerate(steps):
        y = pad + i * (card_h + gap)
        loud = name == "The reply"
        body += f'<rect x="{pad}" y="{y}" width="{W - 2 * pad}" height="{card_h}" rx="20" fill="{p["brand-tint"] if loud else p["card"]}"/>'
        body += f'<g transform="translate({pad + 28} {y + 32})">{icon_svg(ic, p["ink"], 36)}</g>'
        body += head.path(name, pad + 88, y + 62, p["ink"])
        if loud:
            body += f'<circle cx="{pad + 88 + head.width(name) + 9:.1f}" cy="{y + 57}" r="5" fill="{p["brand"]}"/>'
        body += small.path(words, pad + 28, y + 114, p["ink-muted"])
        if i < len(steps) - 1:
            cx, top, bottom = W / 2, y + card_h + 6, y + card_h + gap - 6
            both = name == "The model"
            body += (f'<path d="M{cx} {top}V{bottom}M{cx - 8} {bottom - 8}L{cx} {bottom}L{cx + 8} {bottom - 8}'
                     + (f'M{cx - 8} {top + 8}L{cx} {top}L{cx + 8} {top + 8}' if both else "")
                     + f'" fill="none" stroke="{p["ink-muted"]}" stroke-width="2"/>')
    kit.write(OUT, f"turn-path-phone-{mode}.svg", kit.document(W, H, body, TURN_ALT))


def footer(mode):
    """The full logo, centred: the wordmark's full stop is the coral dot."""
    p = T.palette(mode)
    W, H = 1200, 140
    body = f'<rect width="{W}" height="{H}" rx="24" fill="{p["surface"]}"/>'
    body += logo_full(mode, (W - 5.055 * 48) / 2, (H - 48) / 2, 48)
    kit.write(OUT, f"footer-{mode}.svg", kit.document(W, H, body, "jan haecker."))


if __name__ == "__main__":
    check_example()
    for m in ("light", "dark"):
        hero(m)
        hero(m, phone=True)
        badges(m)
        turn_path(m)
        turn_path_phone(m)
        footer(m)
    print("wrote", OUT)
