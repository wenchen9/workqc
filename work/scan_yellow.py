import zipfile
import re
import os
from collections import Counter

qc_dir = r"C:\Users\adminchen\Desktop\qc"
key = "\u903b\u8f91\u9519\u8bef\u6c47\u603b"  # 逻辑错误汇总
target = None
for f in os.listdir(qc_dir):
    if f.startswith("~$"):
        continue
    if key in f and f.endswith(".xlsx"):
        target = os.path.join(qc_dir, f)
        break
print("target:", target)

z = zipfile.ZipFile(target)
styles = z.read("xl/styles.xml").decode("utf-8")
fill_pat = re.compile(r"<fill>.*?</fill>", re.S)
color_pat = re.compile(r'fgColor[^>]*rgb="(FF)?FFFFFF00"')
yellow_fills = set()
for i, m in enumerate(fill_pat.finditer(styles)):
    if color_pat.search(m.group(0)):
        yellow_fills.add(i)
print("yellow fill index:", sorted(yellow_fills))

# map cellXfs index -> fillId (only inside <cellXfs>...</cellXfs>)
cellxfs_pat = re.compile(r"<cellXfs[^>]*>(.*?)</cellXfs>", re.S)
cellxfs_block = cellxfs_pat.search(styles).group(1)
yellow_xfs = set()
for i, m in enumerate(re.finditer(r"<xf\b[^>]*>", cellxfs_block)):
    fm = re.search(r'fillId="(\d+)"', m.group(0))
    if fm and int(fm.group(1)) in yellow_fills:
        yellow_xfs.add(i)
print("yellow cellXfs index:", sorted(yellow_xfs))

sheet_name = [
    n for n in z.namelist() if re.match(r"xl/worksheets/sheet\d+\.xml", n)
][0]
content = z.read(sheet_name).decode("utf-8")
coord_pat = re.compile(r'<c r="([A-Z]+\d+)"[^>]*s="(\d+)"')
yellow_cells = []
for m in coord_pat.finditer(content):
    coord, s = m.group(1), int(m.group(2))
    if s in yellow_xfs:
        yellow_cells.append(coord)

print("yellow cells total:", len(yellow_cells))
col_counter = Counter(re.match(r"([A-Z]+)\d+", c).group(1) for c in yellow_cells)
print("by column:")
for k, v in col_counter.most_common(30):
    print("  %s: %d" % (k, v))
rows = set(int(re.search(r"\d+$", c).group()) for c in yellow_cells)
print("involved rows:", len(rows))
print("max row:", max(rows))
