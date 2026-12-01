"""Tablas de IDs del POD X3 Live (verificadas en GearBox, 2026-11-29/30).
Fuente: documentos del proyecto pod-x3-live-modelos-ids / efectos-ids / amps-perillas."""

# ---- Categorías (u16 en base+2 de cada bloque) -------------------------
CAT_AMP_GTR, CAT_AMP_BASS, CAT_PREAMP = 2, 3, 4
CAT_CAB_GTR, CAT_CAB_BASS = 258, 259           # 0x102 / 0x103 (bytes 02 01 / 03 01)
CAT_DELAY, CAT_MOD, CAT_REVERB = 514, 515, 516
CAT_STOMP_A, CAT_STOMP_B, CAT_STOMP_C = 512, 517, 522   # compresores / distorsiones / wah-synth
CAT_WAH, CAT_VOL, CAT_MISC, CAT_EQ = 518, 519, 523, 524  # MISC = Gate(0) / Comp(1) / FX loop(10)

# Orden de bloques dentro del registro: base = 228 + 140*n
BLOCKS = ["amp", "cab", "stomp", "mod", "delay", "reverb", "gate", "comp", "eq", "wah", "vol", "fxloop"]

# ---- Amps de guitarra (cat 2) -------------------------------------------
AMPS_GTR = {
    1: "Line 6 21st Century Clean", 2: "CC-Line 6 Sparkle", 3: "CC-Line 6 Twang", 4: "CC-Line 6 Bayou",
    5: "Line 6 JTS-45", 6: "Line 6 Class A", 7: "Line 6 Mood", 8: "Line 6 Spinal Puppet",
    9: "MS-Line 6 Throttle", 10: "Line 6 Chemical X", 11: "CC-Line 6 Purge", 12: "Line 6 Insane",
    13: "MS-Line 6 Octone", 15: "Line 6 Piezacoustic 2", 16: "2001 Zen Master", 17: "1953 Small Tweed",
    18: "1958 Tweed B-Man", 19: "1960 Tiny Tweed", 20: "1964 Blackface 'Lux", 21: "1965 Double Verb",
    22: "CC-1996 Mini Double", 23: "CC-1960 Gibtone Expo", 24: "1960 Two-Tone", 25: "1973 Hiway 100",
    26: "1965 Plexi 45", 27: "1968 Plexi Lead 100", 28: "CC-1968 Brit Plexi Bass 100",
    29: "1968 Plexi Jump Lead", 30: "1968 Plexi Variac'd", 31: "CC-1969 Brit Plexi Lead 200",
    32: "1990 Brit J-800", 33: "1996 Brit JM Pre", 34: "1996 Match Chief", 35: "1993 Match D-30",
    36: "2001 Treadplate Dual", 37: "MS-2001 Cali Diamond Plate", 38: "1985 Cali Crunch",
    39: "1987 Jazz Clean", 40: "CC-1967 Wishbone Silver 12", 41: "1993 Solo 100 Head",
    42: "1960s Super O", 43: "CC-1962 Super O Thunder", 44: "1960 Class A-15",
    45: "1967 Class A-30 Top Boost", 46: "Tube Instrument Preamp", 47: "MS-2002 Bomber Uber",
    48: "CC-2002 Bomber X-TC", 49: "MS-2002 Angel P-Ball", 50: "Line 6 Variax Acoustic",
    51: "CC-Line 6 Super Clean", 52: "CC-Line 6 Super Sparkle", 53: "MS-Line 6 Sparkle Clean",
    54: "CC-Line 6 Crunch", 55: "MS-Line 6 Smash", 56: "MS-Line 6 Fuzz", 57: "MS-Line 6 Chunk Chunk",
    58: "MS-Line 6 Big Bottom", 59: "Line 6 Treadplate", 60: "Line 6 Lunatic", 61: "Line 6 Agro",
    62: "MS-2003 Connor 50", 63: "CC-2003 Deity Crunch", 64: "MS-2003 Deity Lead",
    65: "MS-2003 Deity's Son", 66: "CC-1963 Blackface Vibro", 67: "CC-1967 Double Show",
    68: "CC-1972 Silverface Bass", 69: "MS-1987 Brit Gain Silver J", 70: "MS-1992 Brit Gain J-900 Clean",
    71: "MS-1992 Brit Gain J-900 Dist", 72: "MS-2003 Brit Gain J-2000", 73: "MS-2002 Mississippi Criminal",
    74: "Citrus D-30", 75: "Line 6 Modern Hi Gain", 76: "Line 6 Boutique #1", 77: "Class A-30 Fawn",
    78: "Brit Gain 18", 79: "Brit J-2000 #2",
}
# tag bajo (0x3f10_000N) -> perilla, guitarra (verificado en id 1)
KNOB_GTR = {0: "Bass", 1: "Mid", 2: "Treble", 3: "Drive", 4: "Presence", 5: "Volume"}
# amps de bajo (cat 3): 6 perillas, validado en GearBox con 3 modelos (2026-11-30)
KNOB_BASS = {0: "Bass", 1: "Lo Mid", 2: "Hi Mid", 3: "Drive", 4: "Treble", 5: "Volume"}
# pre-amps (cat 4): Drive, Volume y 4 bandas (Freq + Gain); 2 interruptores de forma en las bandas 1 y 4
# (bandas 1-3 confirmadas moviendo cada tag en GearBox; banda 4 = tags restantes 10/11)
KNOB_PRE = {0: "Freq 1", 1: "Gain 1", 2: "Shape 1", 3: "Drive", 4: "Shape 4", 5: "Volume",
            6: "Freq 2", 7: "Gain 2", 8: "Freq 3", 9: "Gain 3", 10: "Freq 4", 11: "Gain 4"}
# pre-amps 2 y 3 (Vintage UK, Lo-Fi): 8 tags; solo se confirmó Drive (3) y Volume (5) en Vintage UK. Los demás
# siguen sin nombre (el método visual no alcanzó para distinguir HPF / Lo / Hi-mid / Hi Shelf). 5 y 6 sin verificar.
_PRE_UK = {3: "Drive", 5: "Volume", 6: "HPF", 7: "Lo Freq", 8: "Lo Gain", 9: "Hi-Mid Freq", 10: "Hi-Mid Gain", 11: "Hi Shelf"}
_PRE_CONSOLE = {0: "High Pass Freq", 1: "Bass Freq", 2: "Bass", 3: "Low Mid", 4: "Low Mid Freq", 5: "Output",
                6: "Low Mid x10", 7: "High Mid", 8: "High Mid Freq", 9: "High Mid x5", 10: "Treble Freq", 11: "Treble"}
KNOB_PRE_OTHER = {2: dict(_PRE_UK), 3: dict(_PRE_UK), 5: dict(_PRE_CONSOLE), 6: dict(_PRE_CONSOLE)}
PRE_TAGS = {1: list(range(12)), 4: list(range(12)), 2: [3, 5, 6, 7, 8, 9, 10, 11],
            3: [3, 5, 6, 7, 8, 9, 10, 11], 5: list(range(12)), 6: list(range(12))}

AMPS_BASS = {i + 1: n for i, n in enumerate([
    "Line 6 Tube Preamp", "Classic Jazz", "Brit Invader", "Super Thor", "Frankenstein", "Ebony Lux",
    "Doppleganger", "Sub Dub", "1972 Amp 360", "2003 Jaguar", "1975 Alchemist", "1974 Rock Classic",
    "1968 Flip Top", "1998 Adam and Eve", "1958 Tweed B-Man", "1967 Silverface Bass", "1964 Double Show",
    "1989 Eighties", "1973 Hiway 100", "1971 Hiway 200", "1969 British Major", "1968 Brit Bass",
    "2003 California", "1998 Jazz Tone", "1978 Stadium", "2002 Studio Tone", "1967 Motor City",
    "1965 Brit Class A100"])}
PREAMPS = {1: "American Classic", 2: "Vintage UK", 3: "Lo-Fi", 4: "Vintage", 5: "Modern", 6: "Console"}

CABS_GTR = {i + 1: n for i, n in enumerate([
    "1x6 1960s Super O", "1x8 1960 Tiny Tweed", "1x10 1959 Gibtone", "1x10 1960 G-Brand",
    "1x12 2001 Line 6", "1x12 1953 Small Tweed", "1x12 1964 Blackface 'Lux", "1x12 1960 Class A-15",
    "2x2 2001 Mini T", "2x12 2001 Line 6", "2x12 1965 Blackface", "2x12 1996 Match Chief",
    "2x12 1987 Jazz Clean", "2x12 1967 Class A-30", "4x10 2001 Line 6", "4x10 1958 Tweed B-Man",
    "4x12 2001 Line 6", "4x12 1967 Green 20s", "4x12 1968 Green 25s", "4x12 1978 Brit Celest T-75s",
    "4x12 1996 Brit Celest V-30s", "4x12 2001 Treadplate"])}
CABS_GTR.update({24: "1x15 1962 Thunder", 26: "2x12 1967 Wishbone"})   # 23 y 25 sin modelo
CABS_BASS = {i + 1: n for i, n in enumerate([
    "1x12 Boutique", "1x12 Motor City", "1x15 Flip Top", "1x15 Jazz Tone", "1x18 Session",
    "1x18 Amp 360", "1x18 California", "1x18+12 Stadium", "2x10 Modern UK", "2x15 Doubleshow",
    "2x15 California", "2x15 Class A", "4x10 Line 6", "4x10 Tweed", "4x10 Adam and Eve",
    "4x10 Silvercone", "4x10 Session", "4x12 Hiway", "4x12 Green 20s", "4x12 Green 25s",
    "4x15 Big Boy", "8x10 Classic"])}

# ---- Efectos: (cat, id) -> (nombre, {tag_bajo_o_completo: perilla}) ----------
# 'tN' = 0x3f10_000N ; Mix de Mod/Delay/FX = 0x3f010001 ; Mix de Reverb = 0x3f010002
def _t(n): return 0x3f100000 + n
MIX = 0x3f010001
MIX_REVERB = 0x3f010002

def _spec(cat, text, mix=None):
    out = {}
    for item in text.strip().split(" · "):
        head, _, knobs = item.partition(":")
        num, _, name = head.strip().partition(" ")
        d = {}
        for k in filter(None, (s.strip() for s in knobs.split(","))):
            kn, _, tg = k.rpartition(" t")
            d[_t(int(tg))] = kn.strip()
        if mix: d[mix] = "Mix"
        out[(cat, int(num))] = (name.strip(), d)
    return out

EFFECTS = {}
EFFECTS.update(_spec(CAT_STOMP_A, """2 Blue Comp: Sustain t1, Level t2 · 3 FX-Blue Comp Treb: Level t1, Sustain t2 · 4 Red Comp: Sustain t1, Level t2 · 5 Vetta Comp: Sens t1, Level t2 · 6 FX-Vetta Juice: Amount t1, Level t2 · 7 Auto Swell: Ramp t1, Depth t2"""))
EFFECTS[(CAT_STOMP_A, 9)] = ("Female De-Esser", {_t(1): "Frequency", _t(2): "Amount"})   # tags sin confirmar
EFFECTS[(CAT_STOMP_A, 10)] = ("Male De-Esser", {_t(1): "Frequency", _t(2): "Amount"})
EFFECTS.update(_spec(CAT_STOMP_B, """0 Facial Fuzz: Drive t1, Gain t2, Tone t3 · 1 FX-Tube Drive: Drive t1, Treble t2, Gain t3, Bass t4 · 2 Fuzz Pi: Drive t1, Gain t2, Tone t3 · 3 Screamer: Drive t1, Gain t2, Tone t3 · 4 Octave Fuzz: Drive t1, Gain t2, Tone t3 · 5 Classic Distortion: Drive t1, Gain t2, Tone t3 · 6 FX-Killer Z: Drive t1, Contour t2, Gain t3, Mid t4, Midfreq t5 · 7 FX-Boost+EQ: Gain t1, Bass t2, Treble t3, Mid t4, Midfreq t5 · 8 Bass Overdrive: Bass t1, Treble t2, Drive t3, Gain t4 · 9 Bronze Master: Drive t1, Tone t2, Blend t4"""))
EFFECTS.update(_spec(CAT_STOMP_C, """0 Auto Wah: Sensitivity t1, Q t2 · 7 FX-Saturn 5 Ring Mod: Wave t1, Mix t4 · 8 FX-Double Bass: -1 Oct t1, -2 Oct t2, Mix t4 · 10 FX-Dingo Tron: Sens t2, Q t3 · 11 FX-Clean Sweep: Decay t1, Sens t2, Q t3 · 12 FX-Seismik Synth: Wave t1, Mix t4 · 13 Sub Octaves: -1 Oct t1, -2 Oct t2, Mix t4 · 14 Bender: Position t1, Mix t4"""))
for i, n in {1: "FX-Synth Lead", 2: "FX-Synth String", 3: "FX-Synth Analog", 4: "FX-Synth FX", 5: "FX-Buzz Wave", 6: "FX-Rez Synth"}.items():
    EFFECTS[(CAT_STOMP_C, i)] = (n, {_t(1): "Wave", _t(2): "Filter", _t(3): "Decay", _t(4): "Mix"})
EFFECTS[(CAT_STOMP_C, 9)] = ("FX-Synth Harmony", {_t(1): "Wave", _t(4): "Mix"})
EFFECTS.update(_spec(CAT_MOD, """4 Sine Chorus: Speed t0, Depth t1, Bass t2, Treble t3 · 5 Analog Chorus: Speed t0, Depth t1, Bass t2, Treble t3 · 6 Line 6 Flanger: Speed t0, Depth t1 · 7 Jet Flanger: Speed t0, Depth t1, Fdbk t2, Manual t3 · 8 Phaser: Speed t0, Fdbk t1 · 9 U-Vibe: Speed t0, Depth t1 · 10 Opto Tremolo: Speed t0, Wave t1 · 11 Bias Tremolo: Speed t0, Wave t1 · 12 Rotary Drum+Horn: Speed t0, Tone t2 · 13 Rotary Drum: Speed t0, Tone t2 · 14 Auto Pan: Speed t0, Wave t1 · 17 FX-Lumpy Phase: Speed t0, Depth t1, Bass t2, Treble t3 · 18 FX-Stereo Square Chorus: Speed t0, Depth t1, Predelay t2, Fdbk t3 · 19 FX-Expo Flange: Speed t0, Depth t1, Fdbk t2, Predelay t3 · 20 FX-Random Chorus: Speed t0, Depth t1, Bass t2, Treble t3 · 21 FX-Analog Square Chorus: Speed t0, Depth t1, Bass t2, Treble t3 · 23 FX-POD Purple X: Speed t0, Fdbk t1, Depth t2 · 24 FX-Random S&H: Speed t0, Depth t1, Q t2 · 25 FX-Tape Eater: Speed t0, Fdbk t1, Flut t2, Dist t3 · 26 FX-Hi Talk: Speed t0, Depth t1, Q t2 · 27 FX-Sweeper: Speed t0, Depth t1, Q t2, Freq t3 · 28 FX-Warble-Matic: Speed t0, Depth t1, Q t2 · 30 FX-Stereo Expo Chorus: Speed t0, Depth t1, Predelay t2, Fdbk t3 · 31 FX-Stereo Square Flange: Speed t0, Depth t1, Predelay t2, Fdbk t3""", MIX))
EFFECTS.update(_spec(CAT_DELAY, """2 Analog Delay: Time t0, Fdbk t1, Bass t2, Treble t3 · 3 Analog Delay w/Mod: Time t0, Fdbk t1, Speed t2, Depth t3 · 4 Tube Echo: Time t0, Fdbk t1, Flutter t2, Drive t3 · 5 Multi-Head Delay: Time t0, Fdbk t1, Heads t2, Flutter t3 · 6 Sweep Echo: Time t0, Fdbk t1, Speed t2, Depth t3 · 7 Digital Delay: Time t0, Fdbk t1, Bass t2, Treble t3 · 8 Stereo Delay: Time t0, Offset t1, L Fdbk t2, R Fdbk t3 · 9 Ping Pong: Time t0, Fdbk t1, Offset t2, Spread t3 · 10 Reverse Delay: Time t0, Fdbk t1 · 11 FX-Tape Echo: Time t0, Fdbk t1, Bass t2, Treble t3 · 12 FX-Echo Platter: Time t0, Fdbk t1, Heads t2, Flutter t3 · 13 FX-Low Rez: Time t0, Fdbk t1, Tone t2 · 14 FX-Phaze Eko: Time t0, Fdbk t1, Speed t2, Depth t3 · 15 FX-Bubble Echo: Time t0, Fdbk t1, Speed t2, Depth t3""", MIX))
_REV = {2: "Lux Spring", 3: "Standard Spring", 4: "King Spring"}
for i, n in _REV.items():
    EFFECTS[(CAT_REVERB, i)] = (n, {_t(0): "Dwell", _t(2): "Tone", MIX_REVERB: "Mix"})
for i, n in {5: "Small Room", 6: "Tiled Room", 7: "Brite Room", 8: "Dark Hall", 9: "Medium Hall", 10: "Large Hall",
             11: "Rich Chamber", 12: "Chamber", 13: "Cavernous", 14: "Slap Plate", 15: "Vintage Plate",
             16: "Large Plate"}.items():
    EFFECTS[(CAT_REVERB, i)] = (n, {_t(0): "Decay", _t(1): "Predelay", _t(2): "Tone", MIX_REVERB: "Mix"})
for i, n in {0: "Vetta Wah", 3: "Fassel", 4: "Weeper", 5: "Chrome", 6: "Chrome Custom", 7: "Throaty",
             8: "Conductor", 9: "Colorful"}.items():
    EFFECTS[(CAT_WAH, i)] = (n, {0x3f000001: "Position"})
EFFECTS[(CAT_MISC, 0)] = ("Noise Gate", {0x3f000000: "Threshold", 0x3f000003: "Decay"})
EFFECTS[(CAT_MISC, 1)] = ("Compressor", {_t(0): "Gain?", _t(1): "Threshold?"})   # asignación sin confirmar
EFFECTS[(CAT_MISC, 10)] = ("FX Loop", {0x3f000001: "Send?", 0x3f000002: "Return", MIX: "Mix"})
EFFECTS[(CAT_EQ, 2)] = ("4-Band EQ", {_t(0): "Freq 1", _t(1): "Gain 1", _t(2): "Freq 2", _t(3): "Gain 2",
                                      _t(4): "Freq 3", _t(5): "Gain 3", _t(6): "Freq 4", _t(7): "Gain 4"})
EFFECTS[(CAT_VOL, 0)] = ("Volume Pedal", {0x3f000004: "Min Vol", 0x3f000005: "Max Vol"})

# ---- Opciones a nivel de tone (registro de 2048 bytes) ------------------
PEDAL_CONTROL = {0: "Tone 1", 1: "Tone 2", 2: "Both Tones"}     # byte 54, solo registro Tone 1
FOOTSWITCH = {0: "Compressor", 1: "Amp", 2: "FX Loop", 3: "Reverb"}  # byte 87, uno por tone

# ---- USB: IDs de mensajes (clase 0x16) -----------------------------------
USB_INPUT = {0: "Same", 1: "Guitar", 2: "Mic", 3: "Aux", 4: "Variax", 5: "Guitar+Aux", 6: "Guitar+Variax",
             7: "Gtr+Aux+Var"}
USB_OUTPUT = {0: "Match Studio/Dir", 1: "Studio/Dir Tone 1", 2: "Studio/Dir Tone 2", 3: "Combo Front",
              4: "Combo Pwr Amp", 5: "Stack Front", 6: "Stack Power Amp"}
TWEAK_BLOCK = {2: "Stomp", 3: "Mod", 4: "Delay", 5: "Reverb", 7: "Comp", 9: "Wah", 11: "FX loop"}


# ---- Conversiones de unidades (medidas en GearBox) -------------------------
def delay_ms(v): return 20 + 1980 * v
def mod_hz(v): return 0.10 + 14.9 * v
def eq_gain_db(v): return -12.8 + 25.4 * v
def pct(v): return 100 * v


# Subdivisión del delay (byte 81 del registro del tone; medido en GearBox 3.72, 2026-12-01): índice -> (nombre, pulsos).
# 0 = Off (el Time queda en ms). Con una nota, GearBox calcula Time = 60000/BPM x pulsos (límite 20-2000 ms).
DELAY_NOTES = [("Off", 0), ("Whole", 4), ("Half (dot)", 3), ("Half", 2), ("Half (3)", 4 / 3), ("Quarter (dot)", 1.5), ("Quarter", 1),
               ("Quarter (3)", 2 / 3), ("8th (dot)", 0.75), ("8th", 0.5), ("8th (3)", 1 / 3), ("16th (dot)", 0.375), ("16th", 0.25),
               ("16th (3)", 1 / 6)]
