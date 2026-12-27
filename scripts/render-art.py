"""Render the playable card art and components with Pillow and NumPy."""
from pathlib import Path
import math
import random
import sys

from PIL import Image, ImageDraw

ROOT = Path(__file__).resolve().parents[1]
sys.path.insert(0, str(ROOT / "design"))
import artwork

OUT = ROOT / "assets" / "art"
OUT.mkdir(parents=True, exist_ok=True)
artwork.OUT = OUT
from artwork import Paper, moon, ridge, clouds, torii, lantern, ninja, bamboo, paper_mask

INK = "#24202c"
GOLD = "#f4ce88"
RED = "#9c4540"
SILVER = "#e0dcc7"


def scene(index, cold=False):
    if cold:
        p = Paper(390, 500, (32, 49, 64), (97, 124, 126))
        light, haze, far, near = SILVER, "#899f9f", "#577478", "#35434e"
    else:
        p = Paper(390, 500, (61, 26, 39), (151, 68, 61))
        light, haze, far, near = "#e5a378", "#a46056", "#793f45", "#502b38"
    rng = random.Random(index)
    moon(p, 195, 152, 102, light, haze)
    clouds(p, -40, 88, 1, haze)
    clouds(p, 227, 180, .8, haze)
    ridge(p, 327, 120, 95, far, haze, rng)
    ridge(p, 405, 118, 120, near, far, rng)
    return p


def blade(p, x, y, length, direction=1):
    def shape(points, color):
        p.poly([(x + a * direction, y - b) for a, b in points], color)
    shape([(-10, 0), (4, 0), (length*.92, length*.9), (length, length),
           (length*.87, length*.94)], SILVER)
    shape([(-10, 0), (length, length), (2, 4)], "#9caaa7")
    p.line([(x-22*direction, y+24), (x, y)], INK, 12)
    p.line([(x-13*direction, y-13), (x+14*direction, y+12)], GOLD, 5)


def gravedigger(p):
    for x, y, w in [(26, 228, 55), (294, 211, 67), (87, 284, 42)]:
        p.layer([(x, 421), (x+7, y+14), (x+w/2, y), (x+w, y+12),
                 (x+w+8, 421)], "#402f3b", INK, 6)
        p.line([(x+21, y+45), (x+22, y+95)], "#ac7f68", 3)
    ninja(p, 36, 170, 1.21, INK, "#744e4c", GOLD)
    p.line([(232, 254), (307, 417)], "#c9926f", 9)
    p.line([(225, 240), (237, 260)], INK, 13)
    p.layer([(277, 395), (319, 376), (341, 421), (324, 459), (295, 437)],
            "#ab9e8d", INK, 5)
    p.poly([(0, 405), (81, 388), (195, 426), (252, 416), (390, 442),
            (390, 500), (0, 500)], INK)


def troublemaker(p):
    torii(p, 195, 82, 1.8, "#572e38", "#a66053")
    p.layer([(50, 137), (202, 87), (344, 142), (303, 154), (200, 108),
             (69, 155)], INK)
    for x, end in [(63, 322), (151, 217), (229, 214), (325, 310)]:
        p.line([(x, 138), (x, end)], GOLD, 1.3)
    for x, y, tilt in [(50, 297, 1), (336, 300, -1)]:
        p.poly([(x, y), (x+tilt*30, y-26), (x+tilt*37, y-10),
                (x+tilt*24, y+41), (x, y+26)], INK)
        p.line([(x, y+18), (x+tilt*17, y+38), (x+tilt*56, y+17)], INK, 10)
        p.line([(x+tilt*35, y+38), (x+tilt*73, y+75)], INK, 14)
    paper_mask(p, 117, 214, 1.61, "#e7c697", INK, "#d09c6c")
    p.poly([(0, 470), (147, 413), (212, 448), (390, 407), (390, 500), (0, 500)], INK)


def merchant(p):
    p.layer([(147, 435), (177, 397), (186, 150), (204, 150), (215, 397),
             (246, 435)], INK)
    p.ellipse((173, 122, 217, 166), GOLD, outline=INK, width=6)
    p.line([(41, 193), (195, 151), (351, 188)], INK, 14)
    for x, y in [(68, 186), (323, 182)]:
        p.line([(x, y), (x-57, y+130), (x+57, y+130), (x, y)], GOLD, 2)
        p.layer([(x-68, y+130), (x+68, y+130), (x+42, y+164),
                 (x-42, y+164)], INK)
        p.line([(x-66, y+130), (x+66, y+130)], GOLD, 4)
        p.ellipse((x-31, y+75, x+31, y+132), "#ba784b", outline=INK, width=4)
        p.ellipse((x-23, y+80, x+23, y+130), GOLD, outline=RED, width=3)
        p.poly([(x, y+85), (x+7, y+101), (x+20, y+106), (x+7, y+111),
                (x, y+126), (x-7, y+111), (x-20, y+106), (x-7, y+101)], RED)
    lantern(p, 62, 411, 1.8)
    lantern(p, 325, 411, 1.8)


def thief(p):
    bamboo(p, 35, 500, 438, -28, INK, "#5d383b", 33)
    bamboo(p, 378, 500, 450, 20, INK, "#5d383b", 41)
    p.ellipse((117, 140, 277, 300), INK)
    p.ellipse((122, 141, 272, 291), GOLD, outline="#bd784b", width=9)
    p.poly([(197, 155), (212, 201), (256, 216), (212, 230), (197, 279),
            (182, 230), (138, 216), (182, 201)], RED)
    p.layer([(32, 412), (96, 342), (142, 318), (197, 310), (246, 268),
             (263, 238), (273, 243), (269, 274), (250, 304), (258, 310),
             (283, 284), (303, 251), (315, 253), (312, 286), (286, 323),
             (236, 369), (163, 408), (129, 480)], INK, "#181824", 7)
    p.poly([(160, 345), (171, 301), (150, 263), (135, 264), (139, 304),
            (118, 329)], INK)
    p.line([(111, 357), (166, 341), (219, 331), (264, 287)], "#b87a68", 3)
    p.poly([(0, 418), (88, 344), (158, 455), (97, 500), (0, 500)], "#332631")
    p.line([(87, 349), (148, 446)], GOLD, 4)


def judge(p):
    torii(p, 195, 83, 1.84, "#4c3038", "#a66053")
    ninja(p, 42, 128, 1.57, INK, "#855152", GOLD, pose="stand")
    p.layer([(70, 250), (143, 250), (143, 325), (70, 325)], "#bd4c43", INK, 4)
    p.rect((75, 255, 138, 320), RED, GOLD, 2)
    p.line([(90, 272), (123, 272), (107, 300), (91, 284), (122, 284),
            (122, 307), (88, 307)], GOLD, 4)
    p.line([(20, 410), (150, 438), (266, 422), (392, 442)], "#af7865", 2)


def mirror_monk(p):
    for r in [128, 136, 145]:
        p.ellipse((195-r, 231-r, 195+r, 231+r), outline=SILVER, width=2)
    p.ellipse((77, 113, 313, 349), "#28383f", outline=INK, width=9)
    p.ellipse((86, 122, 304, 340), "#749396", outline=SILVER, width=3)
    p.poly([(88, 210), (162, 128), (221, 124), (99, 282)], "#aec7bd")
    p.poly([(165, 332), (295, 185), (303, 232), (208, 337)], "#93adac")
    blade(p, 104, 349, 159)
    blade(p, 286, 349, 159, -1)
    p.ellipse((174, 231, 216, 273), INK, outline=SILVER, width=3)
    p.poly([(0, 473), (125, 388), (195, 413), (263, 388), (390, 473),
            (390, 500), (0, 500)], INK)


def martyr(p):
    p.ellipse((123, 83, 267, 227), "#b18857", outline=INK, width=6)
    p.ellipse((132, 92, 258, 218), GOLD, outline=SILVER, width=3)
    p.poly([(195, 101), (208, 142), (249, 155), (208, 168), (195, 209),
            (182, 168), (141, 155), (182, 142)], "#875440")
    p.layer([(7, 417), (63, 380), (165, 365), (235, 384), (333, 366),
             (390, 418), (390, 500), (0, 500)], "#1b313b")
    p.poly([(66, 365), (154, 260), (180, 252), (165, 282), (185, 277),
            (77, 376)], SILVER)
    p.poly([(200, 243), (225, 230), (216, 250), (237, 241), (305, 174),
            (297, 198), (214, 276)], SILVER)
    p.line([(47, 392), (71, 370)], INK, 15)
    p.line([(56, 354), (86, 385)], GOLD, 6)
    p.poly([(86, 402), (159, 339), (277, 376), (360, 343), (344, 411),
            (264, 418), (154, 378)], "#a95446")
    p.line([(85, 402), (159, 339), (277, 376), (360, 343)], "#dc9d82", 3)


def mastermind(p):
    torii(p, 195, 56, 1.75, "#38474e", "#748585")
    p.layer([(49, 230), (341, 230), (378, 424), (12, 424)], "#c0996d", INK, 11)
    for i in range(9):
        p.line([(49+36.5*i, 230), (12+45.75*i, 424)], INK, 1.4)
        p.line([(49-4.625*i, 230+24.25*i), (341+4.625*i, 230+24.25*i)], INK, 1.4)
    for x, y, color in [(111, 278, INK), (159, 303, SILVER), (234, 303, INK),
                         (152, 376, INK), (278, 352, SILVER), (194, 327, SILVER),
                         (232, 278, SILVER), (109, 327, INK)]:
        p.ellipse((x-16, y-6, x+16, y+14), "#564542")
        p.ellipse((x-15, y-12, x+15, y+10), color, outline="#272734", width=2)
    p.poly([(0, 82), (70, 101), (132, 175), (192, 205), (180, 223),
            (158, 215), (176, 245), (168, 255), (127, 222), (119, 250),
            (101, 238), (89, 192), (0, 142)], INK)
    p.line([(0, 148), (75, 176), (105, 203)], "#8da3a4", 3)
    lantern(p, 53, 88, 1.35)
    lantern(p, 337, 88, 1.35)


def components():
    p = Paper(390, 500, (17, 34, 45), (41, 63, 67))
    for r in (115, 124, 130):
        p.ellipse((195-r, 250-r, 195+r, 250+r), outline="#ad8e64", width=1)
    for i in range(12):
        a = i * 3.14159 / 6
        x, y = 195 + 111 * math.sin(a), 250 + 111 * math.cos(a)
        p.ellipse((x-4, y-4, x+4, y+4), GOLD)
    p.poly([(195, 153), (212, 231), (295, 250), (212, 267), (195, 347),
            (178, 267), (95, 250), (178, 231)], GOLD)
    p.ellipse((175, 230, 215, 270), "#1d2c33")
    for x in (12, 21):
        p.rect((x, x, 390-x, 500-x), None, "#a6875a", 1)
    p.save("back.webp", 124)
    for value in (0, 2, 3, 4):
        img = Image.new("RGBA", (240, 240))
        d = ImageDraw.Draw(img)
        points = [(120, 6), (158, 81), (234, 120), (158, 159), (120, 234),
                  (81, 159), (6, 120), (81, 81)]
        d.polygon(points, fill="#c7a16d", outline="#efd399", width=5)
        d.ellipse((61, 61, 179, 179), fill="#203036", outline="#ffe1a7", width=4)
        if value:
            digits = {
                2: [(102, 105), (108, 93), (127, 93), (138, 103), (135, 115),
                    (101, 146), (139, 146)],
                3: [(101, 94), (133, 94), (114, 116), (132, 119), (138, 131),
                    (127, 147), (105, 147), (99, 138)],
                4: [(130, 151), (130, 91), (97, 130), (143, 130)],
            }
            d.line(digits[value], fill="#fff0d2", width=9, joint="curve")
        else:
            d.polygon([(120, 79), (130, 109), (161, 120), (130, 131), (120, 161),
                       (110, 131), (79, 120), (110, 109)], fill=GOLD)
        img.resize((120, 120), Image.Resampling.LANCZOS).save(OUT / f"honor-{value}.png")


if __name__ == "__main__":
    artwork.emblems()
    artwork.card_illustrations(playable=True)
    for index, painter in enumerate([gravedigger, troublemaker, merchant, thief, judge,
                                     mirror_monk, martyr, mastermind]):
        p = scene(index + 52, cold=index >= 5)
        painter(p)
        role = "spirit-merchant" if painter == merchant else painter.__name__.replace("_", "-")
        p.save(f"{role}.webp", index + 65, texture=5, full_size=True)
    components()
