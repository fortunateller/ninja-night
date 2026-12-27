"""Original paper-cut concept illustrations for the interface proposal.

Run `python design/artwork.py` with Pillow and NumPy to regenerate the assets.
All shapes below are drawn for this project in normalized illustration coordinates.
"""

from pathlib import Path
import math
import random

import numpy as np
from PIL import Image, ImageDraw, ImageFilter


OUT = Path(__file__).with_name("art")
OUT.mkdir(exist_ok=True)
SCALE = 2


class Paper:
    def __init__(self, width, height, top, bottom):
        self.width = width
        self.height = height
        self.image = Image.new("RGB", (width * SCALE, height * SCALE))
        gradient = np.linspace(0, 1, height * SCALE)[:, None, None]
        top = np.array(top, dtype=float)
        bottom = np.array(bottom, dtype=float)
        rows = ((1 - gradient) * top + gradient * bottom).astype(np.uint8)
        self.image.paste(Image.fromarray(np.repeat(rows, width * SCALE, axis=1)))
        self.draw = ImageDraw.Draw(self.image)

    def points(self, points):
        return [(round(x * SCALE), round(y * SCALE)) for x, y in points]

    def poly(self, points, fill):
        self.draw.polygon(self.points(points), fill=fill)

    def line(self, points, fill, width=1):
        self.draw.line(self.points(points), fill=fill, width=max(1, round(width * SCALE)), joint="curve")

    def ellipse(self, bounds, fill=None, outline=None, width=1):
        self.draw.ellipse(tuple(round(v * SCALE) for v in bounds), fill=fill, outline=outline,
                          width=max(1, round(width * SCALE)))

    def rect(self, bounds, fill, outline=None, width=1):
        self.draw.rectangle(tuple(round(v * SCALE) for v in bounds), fill=fill,
                            outline=outline, width=max(1, round(width * SCALE)))

    def layer(self, points, fill, shadow="#10151c", depth=4, rim=None):
        self.poly([(x, y + depth) for x, y in points], shadow)
        self.poly(points, fill)
        if rim:
            self.line(points + [points[0]], rim, .75)

    def save(self, name, seed, texture=4.0, full_size=False):
        rng = np.random.default_rng(seed)
        array = np.asarray(self.image, dtype=np.float32)
        grain = rng.normal(0, texture, array.shape[:2])[:, :, None]
        mottling = rng.normal(0, 4, (max(2, self.height // 23), max(2, self.width // 23)))
        mottling = Image.fromarray(np.uint8(np.clip(mottling * 6 + 128, 0, 255)))
        mottling = mottling.resize(self.image.size, Image.Resampling.BICUBIC).filter(ImageFilter.GaussianBlur(3))
        broad = (np.asarray(mottling, dtype=np.float32) - 128)[:, :, None] * .19
        exposed = Image.fromarray(np.uint8(np.clip(array + grain + broad, 0, 255)))
        if not full_size:
            exposed = exposed.resize((self.width, self.height), Image.Resampling.LANCZOS)
        exposed.save(OUT / name, quality=91)


def moon(p, x, y, r, fill, shade, crescent=False):
    p.ellipse((x-r+2, y-r+4, x+r+2, y+r+4), shade)
    p.ellipse((x-r, y-r, x+r, y+r), fill)
    if crescent:
        p.ellipse((x-r*.4, y-r*1.08, x+r*1.34, y+r*.62), shade)
    else:
        # Uneven, lightly printed paper bands across the disc.
        for offset, factor in [(-.48, .72), (-.12, .96), (.38, .79), (.66, .51)]:
            halfway = r * factor
            yy = y + r * offset
            p.line([(x-halfway, yy), (x+halfway, yy-1)], shade, .55)


def ridge(p, y, amplitude, step, fill, rim, rng):
    step = round(step)
    points = [(-15, y)]
    for x in range(0, p.width + step, step):
        crest = y - rng.uniform(.15, 1) * amplitude
        points.extend([(x + step*.24, crest + amplitude*.20), (x + step*.53, crest),
                       (x + step*.82, crest + amplitude*.36)])
    top = points[:]
    points.extend([(p.width + step, p.height + 10), (-15, p.height + 10)])
    p.layer(points, fill, shadow="#111c24", depth=3)
    p.line(top, rim, 1)


def clouds(p, x, y, scale, fill):
    base = [(0, 15), (22, 15), (30, 8), (61, 8), (72, 0), (143, 0), (154, 8),
            (189, 8), (201, 15), (240, 15), (252, 23), (176, 23), (169, 30),
            (59, 30), (51, 23), (0, 23)]
    p.poly([(x + a*scale, y + b*scale) for a, b in base], fill)


def bamboo(p, x, bottom, height, lean, fill, leaf, seed):
    rng = random.Random(seed)
    top = bottom - height
    width = max(3, height*.023)
    p.poly([(x-width/2, bottom), (x+width/2, bottom), (x+lean+width*.23, top),
            (x+lean-width*.23, top)], fill)
    for fraction in (.20, .37, .54, .72, .87):
        bx, by = x+lean*fraction, bottom-height*fraction
        p.line([(bx-width*.58, by), (bx+width*.52, by-2)], leaf, max(1, width*.2))
        direction = rng.choice([-1, 1])
        end = (bx+direction*height*rng.uniform(.10,.20), by-height*.13)
        p.line([(bx, by), end], fill, 2)
        for shift in range(3):
            t = (shift+1)/4
            px, py = bx+(end[0]-bx)*t, by+(end[1]-by)*t
            size = height*rng.uniform(.08,.13)
            p.poly([(px, py), (px+direction*size*.50, py-size*.04),
                    (px+direction*size, py-size*.40), (px+direction*size*.36, py-size*.30)], fill)
            p.poly([(px, py), (px-direction*size*.44, py-size*.40),
                    (px-direction*size*.86, py-size*.54), (px-direction*size*.55, py-size*.12)], leaf)


def torii(p, x, y, scale, fill, rim):
    def shape(points, color):
        p.poly([(x + a*scale, y + b*scale) for a,b in points], color)

    # The bent lintel and recessed crossbar are cut as independent paper layers.
    shape([(-86, 13), (-53, 17), (53, 17), (86, 13), (80, 24), (52, 29),
           (-52, 29), (-80, 24)], rim)
    shape([(-93, 3), (-60, 8), (60, 8), (93, 3), (89, 13), (56, 20),
           (-56, 20), (-89, 13)], fill)
    for side in (-1, 1):
        shape([(side*54, 24), (side*41, 24), (side*48, 147), (side*64, 147)], fill)
        shape([(side*52, 28), (side*49, 28), (side*57, 146), (side*60,146)], rim)
    shape([(-71, 49), (71, 49), (71, 58), (-71, 58)], fill)
    shape([(-10, 21),(10,21),(10,50),(-10,50)], rim)


def roof(p, x, y, width, height, fill, trim):
    outline = [(x, y+height*.88), (x+width*.10,y+height*.72), (x+width*.27,y+height*.43),
               (x+width*.44,y+height*.12), (x+width*.49,y), (x+width*.55,y+height*.12),
               (x+width*.72,y+height*.43), (x+width*.90,y+height*.72), (x+width,y+height*.88),
               (x+width*.79,y+height), (x+width*.21,y+height)]
    p.layer(outline, fill, shadow="#0b131a", depth=5)
    p.line(outline[:9], trim, 2)
    for i in range(1, 11):
        t = i/11
        ridge_x = x+width*t
        ridge_y = y+height*(.12+.77*abs(t-.5)*2)
        p.line([(x+width*.49,y+5),(ridge_x,ridge_y+height*.10)], trim, .6)


def lantern(p, x, y, s, fill="#cc7856"):
    p.line([(x,y-22*s),(x,y-4*s)], "#17191c", 2*s)
    p.rect((x-12*s,y,x+12*s,y+23*s), "#191e22")
    p.rect((x-9*s,y+3*s,x+9*s,y+20*s), fill)
    for off in (-6,0,6):
        p.line([(x+off*s,y+3*s),(x+off*s,y+20*s)], "#6a3d38", .9*s)
    p.rect((x-14*s,y-2*s,x+14*s,y+2*s), "#101922")
    p.rect((x-14*s,y+22*s,x+14*s,y+26*s), "#101922")


def ninja(p, x, y, s, ink="#101a25", fold="#344954", edge="#9a8c71", direction=1, pose="crouch"):
    """Draw an original silhouette in 210x215 local coordinates."""
    def mapped(q):
        return [(x + direction*a*s, y + b*s) for a,b in q]

    def poly(q, color):
        p.poly(mapped(q), color)

    def line(q, color, width=1):
        p.line(mapped(q), color, width*s)

    if pose == "stand":
        poly([(82,58),(111,60),(140,86),(130,125),(151,193),(120,211),(96,198),
              (80,211),(50,201),(66,145),(62,97)], ink)
        poly([(61,94),(40,141),(61,151),(82,111),(103,107),(112,83)], ink)
        poly([(120,80),(157,121),(179,105),(185,116),(155,145),(110,104)], ink)
        line([(66,97),(83,113),(94,160),(74,197)], fold, 2.8)
        line([(126,105),(120,157),(140,194)], fold, 2.3)
        poly([(69,137),(130,130),(134,139),(65,148)], fold)
        # Blade and wrapping.
        poly([(168,119),(174,113),(218,49),(218,59),(182,123)], edge)
        line([(159,129),(179,108)], ink, 9)
        line([(171,108),(184,121)], fold, 3)
        poly([(75,51),(78,27),(91,14),(107,13),(122,25),(130,49),(121,64),(99,72),(84,63)], ink)
        poly([(82,43),(123,38),(125,47),(83,51)], fold)
        line([(94,44),(117,41)], edge, 2)
        poly([(83,60),(62,66),(42,59),(13,72),(30,55),(54,52),(79,42)], ink)
        line([(81,64),(58,59),(42,63)], fold, 1.8)
    else:
        # Crouched figure with a long scarf, raised sword arm and bent legs.
        poly([(91,60),(116,66),(136,92),(142,128),(127,151),(94,147),
              (70,127),(61,93)], ink)
        poly([(99,134),(126,130),(166,133),(174,145),(158,190),(139,190),
              (144,156),(112,162)], ink)
        poly([(92,134),(113,155),(85,178),(55,191),(24,188),(29,175),(68,161),(77,148)], ink)
        poly([(126,89),(151,101),(170,75),(179,80),(180,94),(158,121),(146,124),(119,111)], ink)
        poly([(72,91),(58,124),(85,140),(91,131),(77,115),(91,98)], ink)
        line([(89,73),(111,87),(103,124),(124,142)], fold, 2.6)
        line([(94,147),(76,170),(47,183)], fold, 2.4)
        line([(130,142),(159,143),(153,173)], fold, 2.4)
        poly([(170,84),(175,76),(218,24),(221,31),(182,87)], edge)
        line([(167,93),(181,76)], ink, 8)
        line([(173,76),(186,87)], fold, 3.2)
        poly([(74,60),(72,40),(82,23),(99,15),(116,23),(130,40),(129,55),
              (115,67),(94,72)], ink)
        poly([(85,44),(128,40),(130,48),(87,53)], fold)
        line([(99,44),(121,42)], edge, 2)
        poly([(83,58),(52,49),(20,53),(0,38),(11,63),(43,72),(78,70),(101,64)], ink)
        line([(84,62),(47,61),(19,53)], fold, 1.6)


def paper_mask(p, x, y, s, face, shade, thread):
    def pts(q):
        return [(x+a*s,y+b*s) for a,b in q]

    head = [(0,25),(17,7),(47,0),(77,7),(94,25),(88,72),(72,101),
            (47,118),(24,101),(7,72)]
    p.layer(pts(head), face, shadow=shade, depth=5*s)
    p.poly(pts([(8,39),(23,30),(44,43),(33,51),(16,48)]), shade)
    p.poly(pts([(50,43),(72,30),(86,39),(77,48),(61,51)]), shade)
    p.poly(pts([(45,48),(53,48),(59,75),(42,75)]), shade)
    p.poly(pts([(25,85),(69,85),(61,96),(33,96)]), shade)
    p.line(pts([(14,30),(28,21),(40,25)]), thread, 1.8*s)
    p.line(pts([(55,25),(69,21),(82,31)]), thread, 1.8*s)
    p.line(pts([(47,0),(47,-78)]), thread, 1.4*s)


def landscape(name, cover):
    w,h = (1440, 860) if cover else (1300, 660)
    p = Paper(w,h,(22,38,48),(46,66,66))
    rng = random.Random(26 if cover else 37)
    mx = w*.73 if cover else w*.50
    my = h*.31 if cover else h*.24
    moon(p,mx,my,h*.205 if cover else h*.14,"#cfac7b" if cover else "#bda17a","#52616a")
    clouds(p,w*.49,h*.18,2.4 if cover else 1.2,"#82908a" if cover else "#53666a")
    clouds(p,w*.69,h*.38,1.6,"#536972")
    ridge(p,h*.65,h*.34,w*.19,"#394f56","#50646a",rng)
    ridge(p,h*.76,h*.33,w*.17,"#293f47","#40545a",rng)
    ridge(p,h*.92,h*.30,w*.20,"#1c3039","#2d4047",rng)
    if cover:
        # Three levels of eaves and a foreground figure on the ridge.
        torii(p,w*.52,h*.41,1.9,"#283a42","#586060")
        roof(p,w*.55,h*.71,w*.67,h*.20,"#182931","#4a5a5a")
        roof(p,w*.60,h*.79,w*.60,h*.19,"#111e28","#35444a")
        ninja(p,w*.67,h*.45,1.64,ink="#101d26",fold="#3f555d",edge="#d3b17e",direction=1)
        for i,(bx,lean) in enumerate([(w*.97,-62),(w*.91,48),(w*.99,-25),(w*.10,10),(w*.045,50)]):
            bamboo(p,bx,h*1.04,h*(.82-i*.045),lean,"#111e27","#293c44",31+i)
        lantern(p,w*.73,h*.91,1.55)
        lantern(p,w*.90,h*.86,1.25)
    else:
        torii(p,w*.50,h*.32,1.71,"#1a2b32","#5a5b54")
        roof(p,-w*.17,h*.62,w*.48,h*.18,"#11232c","#465957")
        roof(p,w*.70,h*.63,w*.45,h*.19,"#142731","#495955")
        lantern(p,w*.15,h*.81,1.25)
        lantern(p,w*.85,h*.82,1.25)
        for i,(bx,lean) in enumerate([(22,55),(85,-35),(w-18,-55),(w-83,30)]):
            bamboo(p,bx,h*1.01,h*(.82-i*.03),lean,"#101e26","#293d43",71+i)
    p.save(name,12 if cover else 13,texture=4.7)


def card_illustrations(playable=False):
    palette = {
        "spy": ((67,64,37),(132,103,52),"#d9b875","#7e744e","#64613c","#353e35"),
        "mystic": ((75,52,50),(160,103,68),"#f3c27e","#a96d5d","#87594c","#523f40"),
        "trickster": ((64,36,44),(130,65,62),"#db9678","#ac665c","#824b51","#452c38"),
        "assassin": ((45,44,73),(98,79,114),"#ceafce","#81718e","#655c7b","#39374e"),
        "shinobi": ((31,53,69),(70,107,121),"#c6d9ce","#779c9e","#506f7c","#2f4759"),
        "special": ((43,54,63),(95,113,116),"#dfdac5","#93a5a1","#657a7f","#374b54"),
    }
    for idx,(name,colors) in enumerate(palette.items()):
        if playable and name == "special":
            continue
        top,bottom,light,cloud,far,near = colors
        p = Paper(390,500,top,bottom)
        rng = random.Random(300+idx)
        moon(p,245 if name != "mystic" else 195,138,88,light,cloud,crescent=name=="assassin")
        clouds(p,0,82,.9,cloud)
        clouds(p,204,182,.65,cloud)
        ridge(p,323,156,110,far,cloud,rng)
        ridge(p,400,154,103,near,far,rng)
        if name == "spy":
            torii(p,238,212,.84,near,far)
            roof(p,-38,348,470,87,"#202f2d","#6c6a49")
            ninja(p,37,182,1.14,ink="#152629",fold="#53594a",edge=light)
            bamboo(p,34,500,456,-15,"#1c302d","#515943",42)
            bamboo(p,355,500,417,18,"#182b29","#465740",43)
        elif name == "mystic":
            torii(p,195,103,1.48,"#673e3d","#ba805d")
            for r in (54,72,93):
                p.ellipse((195-r,229-r,195+r,229+r),outline=light,width=1.1)
            # Robed figure at the shrine and hands reaching toward a seal.
            p.poly([(152,241),(112,284),(79,388),(122,434),(195,418),(272,434),(312,388),
                    (278,280),(237,241)],"#2a2930")
            p.poly([(118,292),(158,255),(174,221),(183,230),(168,280),(149,321)],"#3c3334")
            p.poly([(273,292),(232,254),(216,221),(207,230),(222,280),(242,321)],"#3c3334")
            p.ellipse((149,178,241,280),"#28272c")
            p.poly([(154,217),(236,217),(226,231),(164,231)],"#76514b")
            p.line([(173,223),(190,223)],light,2)
            p.line([(200,223),(218,223)],light,2)
            p.ellipse((181,139,209,167),light,outline="#8a6452",width=2)
            p.line([(195,118),(195,139)],light,1)
            p.line([(195,167),(195,187)],light,1)
            p.line([(127,376),(152,320),(178,289)],"#8a6254",3)
            p.line([(264,376),(243,318),(213,289)],"#8a6254",3)
            lantern(p,44,366,1.35,light)
            lantern(p,347,366,1.35,light)
        elif name == "trickster":
            torii(p,199,107,1.54,"#412835","#9d5755")
            for px in (56,105,177,232,284,341):
                p.line([(px,-10),(px,294)],"#c0846e",.95)
            paper_mask(p,56,167,1.53,"#dca684","#452e39","#efb691")
            paper_mask(p,191,209,1.57,"#924c4c","#2c2431","#dc9a77")
            p.layer([(0,423),(177,375),(390,414),(390,500),(0,500)],"#322833")
            p.line([(0,423),(177,375),(390,414)],"#a15b52",1.6)
        elif name == "assassin":
            roof(p,-40,350,462,80,"#282a3b","#77748a")
            ninja(p,327,168,1.32,ink="#202333",fold="#524c66",edge=light,direction=-1)
            p.poly([(21,464),(293,239),(314,224),(155,377),(53,479)],"#a68fae")
            p.line([(19,464),(308,226)],light,1.1)
            for num in range(10):
                offset = num*20
                p.line([(0,355+offset),(63,313+offset)],"#5c526d",1)
        elif name == "shinobi":
            torii(p,91,215,.76,"#263f4c","#6d8f97")
            roof(p,-22,355,440,81,"#203440","#658b92")
            ninja(p,65,128,1.47,ink="#122a37",fold="#426471",edge=light,pose="stand")
            bamboo(p,17,500,407,27,"#1c3440","#41636c",17)
            clouds(p,55,399,.83,"#527581")
        else:
            # A moon and mirrored folded blades frame the quiet special-card motif.
            for r in (113,132,150):
                p.ellipse((195-r,238-r,195+r,238+r),outline=cloud,width=1.2)
            p.poly([(195,77),(213,197),(331,235),(214,252),(195,392),(173,253),
                    (59,235),(173,197)],"#cecbb8")
            p.poly([(195,77),(195,235),(331,235),(214,252),(195,392),(195,235),(59,235),
                    (173,197)],"#778e8d")
            p.ellipse((177,218,213,254),"#24363d",outline=light,width=2)
            p.line([(0,408),(390,408)],far,1)
        p.layer([(0,479),(76,464),(117,479),(202,453),(278,473),(350,462),(390,474),
                 (390,500),(0,500)],"#192a32",depth=3)
        output = "shapeshifter" if playable and name == "trickster" else name
        p.save(f"{output}.webp",51+idx,texture=5.3,full_size=playable)


def crest(name, color, draw_symbol):
    dim = 320
    img = Image.new("RGBA", (dim*2,dim*2), (0,0,0,0))
    d = ImageDraw.Draw(img)
    def pts(p):
        return [(round(x*2),round(y*2)) for x,y in p]
    def poly(p,fill):
        d.polygon(pts(p),fill=fill)
    def line(p,fill,width):
        d.line(pts(p),fill=fill,width=width*2,joint="curve")
    d.ellipse((24*2,24*2,296*2,296*2),outline=color,width=5*2)
    d.ellipse((39*2,39*2,281*2,281*2),outline=color,width=1*2)
    draw_symbol(poly,line,d)
    img.resize((dim,dim),Image.Resampling.LANCZOS).save(OUT/f"{name}.png")


def emblems():
    def lotus(poly,line,d):
        c="#8fd9ce"
        poly([(160,71),(192,117),(185,151),(160,181),(135,151),(128,117)],c)
        poly([(104,96),(143,137),(153,178),(111,168),(84,137),(78,107)],c)
        poly([(216,96),(177,137),(167,178),(209,168),(236,137),(242,107)],c)
        poly([(63,157),(115,180),(157,202),(124,220),(91,204),(71,185)],c)
        poly([(257,157),(205,180),(163,202),(196,220),(229,204),(249,185)],c)
        poly([(112,235),(160,218),(208,235),(160,246)],c)

    def crane(poly,line,d):
        c="#efa090"
        poly([(65,97),(147,135),(169,174),(112,154)],c)
        poly([(255,94),(177,135),(151,175),(213,151)],c)
        poly([(152,157),(181,125),(211,113),(202,143),(172,180),(160,225),(141,195)],c)
        poly([(186,127),(200,93),(226,71),(239,78),(212,98),(203,132)],c)
        poly([(226,72),(251,80),(239,85),(226,82)],c)
        poly([(148,188),(134,244),(154,229),(165,198)],c)
        line([(168,184),(181,239)],c,4)

    def ronin(poly,line,d):
        c="#c1b2e1"
        d.arc((73*2,73*2,247*2,247*2),start=30,end=312,fill=c,width=16*2)
        poly([(103,231),(213,93),(229,81),(221,103),(122,247)],c)
        line([(102,218),(136,243)],c,8)
        poly([(89,244),(99,230),(110,239),(99,253)],c)

    crest("lotus","#8fd9ce",lotus)
    crest("crane","#efa090",crane)
    crest("ronin","#c1b2e1",ronin)


if __name__ == "__main__":
    landscape("cover.webp", cover=True)
    landscape("courtyard.webp", cover=False)
    card_illustrations()
    emblems()
    print(f"Concept art saved in {OUT}")
