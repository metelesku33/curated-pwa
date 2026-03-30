#!/usr/bin/env python3
"""Generate PWA icons for CURATED app"""
import os

os.makedirs("icons", exist_ok=True)

def make_icon(size):
    r = size // 2
    font_size = size * 0.28
    letter_x = size * 0.5
    letter_y = size * 0.62

    svg = f'''<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 {size} {size}" width="{size}" height="{size}">
  <defs>
    <linearGradient id="bg" x1="0%" y1="0%" x2="100%" y2="100%">
      <stop offset="0%" style="stop-color:#4d44e3"/>
      <stop offset="100%" style="stop-color:#4034d7"/>
    </linearGradient>
  </defs>
  <rect width="{size}" height="{size}" rx="{size * 0.22}" fill="url(#bg)"/>
  <text x="{letter_x}" y="{letter_y}" text-anchor="middle"
    font-family="Georgia, serif" font-weight="900"
    font-size="{font_size}" fill="white" letter-spacing="-1">C</text>
</svg>'''
    return svg

for size in [72, 96, 128, 144, 152, 192, 384, 512]:
    with open(f"icons/icon-{size}.png", "w") as f:
        # Write SVG as placeholder (in real build, convert with cairosvg or sharp)
        svg_content = make_icon(size)
        f.write(svg_content)
    # Also save actual SVG
    with open(f"icons/icon-{size}.svg", "w") as f:
        f.write(make_icon(size))

print("Icons generated as SVG placeholders.")
print("For production, convert SVGs to PNG using: npx sharp-cli or cairosvg")
