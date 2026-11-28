#!/usr/bin/env python3
"""Compara screenshots con/sin capa volumétrica de colas de cometas.

El OFF se captura exactamente un período del breathe después del ON, así que
los haces/cintas están en la misma fase: la resta ON-OFF mide SOLO el aporte
de la capa de puffs (aditiva, solo puede sumar luz).

Métricas (por píxeles, no por modelos de visión):
- added:   píxeles donde ON es >10 niveles más brillante (glow volumétrico)
- removed: píxeles donde ON es >10 más oscuro (ruido residual de fase/flicker)
- peak/area/reach del ON: informativos (blowout y cobertura)

PASS: added >= 15000 (volumetría claramente presente en macro) y
      removed <= 35% de added (A/B determinista) y reach no degradado.
"""
import sys
from PIL import Image
import numpy as np

def luminance(path):
    return np.asarray(Image.open(path).convert('L'), dtype=np.int16)

def profile(path):
    im = np.asarray(Image.open(path).convert('L'), dtype=np.uint8)
    h, w = im.shape
    x0, y0 = w // 2 - 400, h // 2 - 250
    best, bx, by = -1, w // 2, h // 2
    for y in range(max(y0, 0), min(y0 + 500, h), 2):
        for x in range(max(x0, 0), min(x0 + 800, w), 2):
            v = int(im[y, x])
            if v > best:
                best, bx, by = v, x, y
    gx0, gx1 = max(bx - 450, 0), min(bx + 450, w)
    gy0, gy1 = max(by - 280, 0), min(by + 280, h)
    win = im[gy0:gy1, gx0:gx1]
    area = int((win > 42).sum())
    return {'peak': best, 'cx': bx, 'cy': by, 'area': area}

on_l, off_l = luminance(sys.argv[1]), luminance(sys.argv[2])
d = on_l - off_l
added = int((d > 10).sum())
removed = int((d < -10).sum())
on_p, off_p = profile(sys.argv[1]), profile(sys.argv[2])
print('ON :', on_p)
print('OFF:', off_p)
print('diff: added=%d removed=%d suma=%d max=%d' % (added, removed, int(d.sum()), int(d.max())))

reach_on = float((on_l > 35).sum())
reach_off = float((off_l > 35).sum())
print('glow_total ON=%d OFF=%d (ratio %.2fx)' % (reach_on, reach_off, reach_on / max(reach_off, 1)))

ok_added = added >= 15000
ok_removed = removed <= added * 0.35
ok_glow = reach_on >= reach_off * 0.99
print('added>=15000:', ok_added, '| removed<=35%added:', ok_removed, '| glow no degradado:', ok_glow)
print('VEREDICTO_PIXELS:', 'PASS' if (ok_added and ok_removed and ok_glow) else 'FAIL')
