"""Brand-neutral building blocks for README graphics that GitHub renders.

GitHub strips CSS, scripts and style attributes from README HTML, and loads
no web fonts inside an SVG shown through <img>. Everything a README needs
to look designed therefore ships as self-contained SVG: text is outlined
from the brand font into paths, colours come from a theme file, and each
graphic is written twice, once per GitHub colour scheme, for a <picture>
element to choose between.

A theme is a JSON file (see themes/) with a palette per mode, the font
files per weight, and asset paths. A repo builds its own graphics with a
small script that imports this module, and adds brand-specific pieces of
its own on top.
"""

import json
import os
import re
import urllib.request
from functools import lru_cache
from xml.sax.saxutils import escape

import uharfbuzz as hb
from fontTools.pens.svgPathPen import SVGPathPen
from fontTools.pens.transformPen import TransformPen
from fontTools.ttLib import TTFont

HERE = os.path.dirname(os.path.abspath(__file__))
FONT_CACHE = os.path.join(HERE, ".fonts")


# Theme -----------------------------------------------------------------

class Theme:
    """A loaded theme. `root` is the folder theme paths are relative to."""

    def __init__(self, path, root):
        with open(path, encoding="utf-8") as f:
            self.data = json.load(f)
        self.root = root
        self.name = self.data["name"]
        self.font = self.data["font"]
        self.radius = self.data.get("radius", {"card": 22, "panel": 16, "control": 12})

    def palette(self, mode):
        return self.data["palette"][mode]

    def asset(self, key):
        return os.path.join(self.root, self.data["assets"][key])


# Fonts and outlined text -----------------------------------------------

def _font_file(theme, weight):
    """Local path of the theme's font at a weight, downloading it once.

    A theme lists either a local file or a URL per weight. Downloads go to
    a cache folder next to this file, which git ignores, so no font binary
    enters a repo.
    """
    src = theme.font["files"][str(weight)]
    if not src.startswith("http"):
        return os.path.join(theme.root, src)
    os.makedirs(FONT_CACHE, exist_ok=True)
    local = os.path.join(FONT_CACHE, f"{theme.font['family'].replace(' ', '')}-{weight}.ttf")
    if not os.path.exists(local):
        req = urllib.request.Request(src, headers={"User-Agent": "readme-kit"})
        with urllib.request.urlopen(req) as r, open(local, "wb") as out:
            out.write(r.read())
    return local


@lru_cache(maxsize=None)
def _load(path):
    with open(path, "rb") as f:
        blob = hb.Blob(f.read())
    face = hb.Face(blob)
    tt = TTFont(path)
    return hb.Font(face), tt, tt.getGlyphSet(), tt.getGlyphOrder(), tt["head"].unitsPerEm


def _num(v):
    return f"{v:.1f}".rstrip("0").rstrip(".")


class Text:
    """Outlines a run of text with kerning and tracking applied.

    `tracking` is in em, as in CSS letter-spacing. `features` passes
    OpenType features to the shaper, for example {"tnum": True}.
    """

    def __init__(self, theme, weight, size, tracking=0.0, features=None):
        self.font_path = _font_file(theme, weight)
        self.size = size
        self.tracking = tracking
        self.features = {"kern": True, "liga": True, **(features or {})}

    def _shape(self, s):
        font, *_ = _load(self.font_path)
        buf = hb.Buffer()
        buf.add_str(s)
        buf.guess_segment_properties()
        hb.shape(font, buf, self.features)
        return buf.glyph_infos, buf.glyph_positions

    def width(self, s):
        _, _, _, _, upem = _load(self.font_path)
        _, pos = self._shape(s)
        scale = self.size / upem
        adv = sum(p.x_advance for p in pos) * scale
        return adv + self.tracking * self.size * max(len(pos) - 1, 0)

    def d(self, s, x, y):
        """SVG path data for `s` with its baseline starting at (x, y)."""
        _, _, gs, order, upem = _load(self.font_path)
        infos, pos = self._shape(s)
        scale = self.size / upem
        track = self.tracking * self.size
        pen = SVGPathPen(gs, ntos=_num)
        cx = x
        for info, p in zip(infos, pos):
            gx = cx + p.x_offset * scale
            gy = y - p.y_offset * scale
            gs[order[info.codepoint]].draw(TransformPen(pen, (scale, 0, 0, -scale, gx, gy)))
            cx += p.x_advance * scale + track
        return pen.getCommands()

    def path(self, s, x, y, fill, anchor="start", extra=""):
        if anchor != "start":
            w = self.width(s)
            x -= w if anchor == "end" else w / 2
        return f'<path d="{self.d(s, x, y)}" fill="{fill}"{extra}/>'

    def wrap(self, s, max_width):
        lines, line = [], ""
        for word in s.split():
            trial = f"{line} {word}".strip()
            if line and self.width(trial) > max_width:
                lines.append(line)
                line = word
            else:
                line = trial
        if line:
            lines.append(line)
        return lines


# SVG helpers -----------------------------------------------------------

def embed(path, x, y, width=None, height=None, recolor=None, attrs=""):
    """Places another SVG file inside a graphic as a nested <svg>.

    Give a width or a height; the other follows from the file's viewBox.
    `recolor` maps hex colours in the file to replacements, so one drawing
    serves both modes.
    """
    with open(path, encoding="utf-8") as f:
        src = f.read()
    vb = re.search(r'viewBox="([^"]+)"', src).group(1)
    vx, vy, vw, vh = (float(v) for v in vb.split())
    if width is None:
        width = height * vw / vh
    if height is None:
        height = width * vh / vw
    inner = re.sub(r"^.*?<svg[^>]*>", "", src, count=1, flags=re.S)
    inner = inner.rsplit("</svg>", 1)[0]
    root_attrs = re.search(r"<svg([^>]*)>", src).group(1)
    keep = " ".join(
        m.group(0)
        for m in re.finditer(r'(fill|stroke|stroke-width|stroke-linecap|stroke-linejoin)="[^"]*"', root_attrs)
        if f' {m.group(1)}="' not in f" {attrs}"
    )
    out = (
        f'<svg x="{_num(x)}" y="{_num(y)}" width="{_num(width)}" height="{_num(height)}" '
        f'viewBox="{vb}" {keep} {attrs}>{inner}</svg>'
    )
    for old, new in (recolor or {}).items():
        out = re.sub(re.escape(old), new, out, flags=re.I)
    return out


def document(width, height, body, title, css=""):
    style = f"<style>{css}</style>" if css else ""
    return (
        f'<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {width} {height}" '
        f'width="{width}" height="{height}" role="img" aria-label="{escape(title)}">'
        f"<title>{escape(title)}</title>{style}{body}</svg>\n"
    )


def write(out_dir, name, svg):
    os.makedirs(out_dir, exist_ok=True)
    with open(os.path.join(out_dir, name), "w", encoding="utf-8") as f:
        f.write(svg)


# Reduced motion turns every animation off, so a graphic's resting state
# must be its final state: animations only describe how it gets there.
REDUCED_MOTION = "@media (prefers-reduced-motion: reduce){*{animation:none!important}}"


# Components ------------------------------------------------------------

def badge(theme, mode, label, tone, icon=None):
    """A status pill: icon plus word on the tone's tint, as in the app.

    `tone` names a status in the palette (success, info, warning, error,
    inactive). Colour never carries the meaning alone: the word does.
    """
    p = theme.palette(mode)
    text = Text(theme, theme.font.get("label", 500), 13, 0.01)
    pad_l, pad_r, gap, icon_size, h = (8 if icon else 10), 10, 6, 16, 28
    tw = text.width(label)
    w = pad_l + (icon_size + gap if icon else 0) + tw + pad_r
    fg = p[tone]
    body = f'<rect width="{_num(w)}" height="{h}" rx="{h / 2}" fill="{p[tone + "-tint"]}"/>'
    x = pad_l
    if icon:
        body += embed(icon, x, (h - icon_size) / 2, icon_size, recolor={"#241E1A": fg}, attrs='stroke-width="1.5"')
        x += icon_size + gap
    body += text.path(label, x, 18.5, fg)
    return document(round(w + 0.5), h, body, label), round(w + 0.5)


def flow(theme, mode, columns, edges, title, width=1200, card_w=250, card_h=150, gap_y=36, decorate=None):
    """A left-to-right diagram of cards joined by right-angled arrows.

    `columns` is a list of lists of nodes; each node is a dict with `id`,
    `title`, `body`, an optional `icon` path and an optional `tone`
    ("loud" puts it on the brand tint). `decorate(node, x, y, w, h)` lets a
    brand script add its own marks to a card.
    """
    p = theme.palette(mode)
    r = theme.radius["panel"]
    head = Text(theme, theme.font.get("heading", 700), 20, -0.015)
    small = Text(theme, theme.font.get("body", 400), 15, 0)
    n = len(columns)
    step = (width - 2 * 40 - card_w) / (n - 1)
    tallest = max(len(c) for c in columns)
    height = 2 * 40 + tallest * card_h + (tallest - 1) * gap_y
    pos, body = {}, ""
    for ci, col in enumerate(columns):
        x = 40 + ci * step
        col_h = len(col) * card_h + (len(col) - 1) * gap_y
        y0 = (height - col_h) / 2
        for ni, node in enumerate(col):
            pos[node["id"]] = (x, y0 + ni * (card_h + gap_y))
    for a, b in edges:
        ax, ay = pos[a]
        bx, by = pos[b]
        x1, y1, x2, y2 = ax + card_w, ay + card_h / 2, bx - 6, by + card_h / 2
        mx = (x1 + x2) / 2
        d = f"M{_num(x1)} {_num(y1)}H{_num(mx)}V{_num(y2)}H{_num(x2)}"
        body += f'<path d="{d}" fill="none" stroke="{p["ink-muted"]}" stroke-width="1.75" stroke-linejoin="miter"/>'
        body += (
            f'<path d="M{_num(x2 - 6)} {_num(y2 - 6)}l6 6-6 6" fill="none" stroke="{p["ink-muted"]}" '
            f'stroke-width="1.75" stroke-linecap="square" stroke-linejoin="miter"/>'
        )
    for col in columns:
        for node in col:
            x, y = pos[node["id"]]
            loud = node.get("tone") == "loud"
            fill = p["brand-tint"] if loud else p["card"]
            body += f'<rect x="{_num(x)}" y="{_num(y)}" width="{card_w}" height="{card_h}" rx="{r}" fill="{fill}"/>'
            if not loud:
                body += (
                    f'<rect x="{_num(x + 0.5)}" y="{_num(y + 0.5)}" width="{card_w - 1}" height="{card_h - 1}" '
                    f'rx="{r}" fill="none" stroke="{p["line"]}"/>'
                )
            if node.get("icon"):
                body += embed(node["icon"], x + 20, y + 20, 24, recolor={"#241E1A": p["ink"]})
            body += head.path(node["title"], x + 20, y + 78, p["ink"])
            for li, line in enumerate(small.wrap(node["body"], card_w - 40)[:2]):
                body += small.path(line, x + 20, y + 104 + li * 22, p["ink-muted"])
            if decorate:
                body += decorate(node, x, y, card_w, card_h, mode) or ""
    bg = f'<rect width="{width}" height="{height}" rx="{theme.radius["card"]}" fill="{p["surface"]}"/>'
    return document(width, height, bg + body, title)


def banner(theme, mode, title, subtitle, icon=None, width=1200, height=120, mark=None):
    """A flat page header for a sub-README: icon, title and one line.

    Flat on purpose: textures and characters belong to the front page.
    `mark` is an optional (path, size) drawn at the right edge, such as a
    logo mark.
    """
    p = theme.palette(mode)
    head = Text(theme, theme.font.get("display", 700), 40, -0.025)
    sub = Text(theme, theme.font.get("body", 400), 17)
    body = f'<rect width="{width}" height="{height}" rx="{theme.radius["card"]}" fill="{p["card"]}"/>'
    body += (
        f'<rect x=".5" y=".5" width="{width - 1}" height="{height - 1}" rx="{theme.radius["card"]}" '
        f'fill="none" stroke="{p["line"]}"/>'
    )
    x = 36
    if icon:
        body += f'<rect x="{x}" y="{(height - 56) / 2}" width="56" height="56" rx="{theme.radius["control"]}" fill="{p["surface"]}"/>'
        body += embed(icon, x + 14, (height - 28) / 2, 28, recolor={"#241E1A": p["ink"]}, attrs='stroke-width="1.75"')
        x += 80
    body += head.path(title, x, height / 2 + 4, p["ink"])
    body += sub.path(subtitle, x + 2, height / 2 + 32, p["ink-muted"])
    if mark:
        path, size = mark
        body += embed(path, width - 36 - size, (height - size) / 2, size)
    return document(width, height, body, f"{title}. {subtitle}")


def roadmap(theme, mode, steps, title, width=1200, dot=None, icons=None):
    """A row of phases on one track, each marked done, in progress or open.

    `steps` is a list of (label, state) with state in done, progress, open.
    Done uses success, in progress uses info, open uses inactive; every
    state also prints its word, so colour never carries it alone. `dot`
    returns the polygon points for a marker at (cx, cy, r), so a brand can
    use its own shape; the default is a circle.
    """
    p = theme.palette(mode)
    tone = {"done": "success", "progress": "info", "open": "inactive"}
    word = {"done": "Done", "progress": "In progress", "open": "Open"}
    label = Text(theme, theme.font.get("heading", 700), 15, -0.01)
    state = Text(theme, theme.font.get("label", 500), 13, 0.01)
    n = len(steps)
    pad, height, ty = 40, 150, 48
    step = (width - 2 * pad) / n
    body = f'<rect width="{width}" height="{height}" rx="{theme.radius["card"]}" fill="{p["surface"]}"/>'
    for i in range(n - 1):
        x1 = pad + step * (i + 0.5)
        done = steps[i][1] == "done"
        colour = p["success"] if done else p["line"]
        body += f'<line x1="{_num(x1)}" y1="{ty}" x2="{_num(x1 + step)}" y2="{ty}" stroke="{colour}" stroke-width="2"/>'
    for i, (name, st) in enumerate(steps):
        cx = pad + step * (i + 0.5)
        fg = p[tone[st]]
        r = 11
        shape = (
            f'<polygon points="{dot(cx, ty, r)}"' if dot else f'<circle cx="{_num(cx)}" cy="{ty}" r="{r}"'
        )
        fill = p[tone[st] + "-tint"] if st != "done" else fg
        body += f'{shape} fill="{fill}" stroke="{fg}" stroke-width="2"/>'
        if st == "done":
            body += (
                f'<path d="M{_num(cx - 4.5)} {ty}l3 3 6-6.5" fill="none" stroke="{p["card"]}" '
                f'stroke-width="2" stroke-linecap="square" stroke-linejoin="miter"/>'
            )
        elif st == "progress":
            body += f'<rect x="{_num(cx - 3)}" y="{ty - 3}" width="6" height="6" fill="{fg}" transform="rotate(45 {_num(cx)} {ty})"/>'
        lines = label.wrap(name, step - 12)[:2]
        for li, line in enumerate(lines):
            body += label.path(line, cx, ty + 38 + li * 19, p["ink"], anchor="middle")
        body += state.path(word[st], cx, ty + 38 + len(lines) * 19 + 4, fg, anchor="middle")
    return document(width, height, body, title)


def heading_mark(theme, mode, colour, icon=None, size=28, shape=None):
    """A small tile that sits before a Markdown heading.

    The tile is the colour at low opacity with the icon drawn in the full
    colour, so it stays quiet beside the heading text. Without an icon it
    is a small solid mark for lower heading levels. `shape(size)` returns
    polygon points for a brand shape; the default is a rounded square.
    """
    if icon is None:
        s = size
        body = f'<polygon points="{s / 2},0 {s},{s / 2} {s / 2},{s} 0,{s / 2}" fill="{colour}"/>'
        return document(s, s, body, "")
    outline = (
        f'<polygon points="{shape(size)}"' if shape else f'<rect width="{size}" height="{size}" rx="{size * 0.28:.1f}"'
    )
    body = f'{outline} fill="{colour}" fill-opacity=".2"/>'
    inner = size * 0.68
    body += embed(icon, (size - inner) / 2, (size - inner) / 2, inner, recolor={"#241E1A": colour}, attrs='stroke-width="2"')
    return document(size, size, body, "")


def section_heading(theme, mode, title, colour, number=None, label=None, icon=None, shape=None, level=2, width=1000):
    """A heading drawn in a section colour, for READMEs that colour-code topics.

    Markdown headings can't take a colour on GitHub, so the heading becomes
    an image and the README places `<a name>` before it to keep the anchor.
    Level 2 has an icon tile, an optional number above the title, an
    optional code path at the right and a rule underneath; level 3 is a
    diamond and the title.
    """
    p = theme.palette(mode)
    if level == 3:
        t = Text(theme, theme.font.get("heading", 700), 20, -0.015)
        body = f'<polygon points="6,16 12,22 6,28 0,22" fill="{colour}"/>'
        body += t.path(title, 22, 29, colour)
        return document(width, 40, body, title)
    t = Text(theme, theme.font.get("heading", 700), 28, -0.015)
    small = Text(theme, theme.font.get("label", 500), 13, 0.01, {"tnum": True})
    h, tile, x = 78, 44, 60
    body = ""
    if icon:
        outline = f'<polygon points="{shape(tile)}"' if shape else f'<rect width="{tile}" height="{tile}" rx="12"'
        body += f'<g transform="translate(0 14)">{outline} fill="{colour}" fill-opacity=".16"/>'
        body += embed(icon, 10, 10, 24, recolor={"#241E1A": colour}, attrs='stroke-width="1.75"') + "</g>"
    if number:
        body += small.path(number, x, 26, colour)
    body += t.path(title, x - 1, 56, colour)
    if label:
        body += small.path(label, width, 56, p["ink-muted"], anchor="end")
    body += f'<rect y="{h - 1}" width="{width}" height="1" fill="{p["line"]}"/>'
    body += f'<rect x="{x}" y="{h - 2}" width="{_num(t.width(title))}" height="2" fill="{colour}"/>'
    return document(width, h, body, title)


def picture(light, dark, alt, width=None, align=None):
    """The README markup that shows `dark` to dark-mode readers."""
    w = f' width="{width}"' if width else ""
    pic = (
        f'<picture><source media="(prefers-color-scheme: dark)" srcset="{dark}">'
        f'<img src="{light}" alt="{escape(alt)}"{w}></picture>'
    )
    return f'<p align="{align}">{pic}</p>' if align else pic
