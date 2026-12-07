#!/usr/bin/env python3
"""Build the illustrated Chinese user guide with ReportLab and Pillow."""

import argparse
from html import escape
from io import BytesIO
import os
from pathlib import Path

from PIL import Image
from reportlab.lib.colors import HexColor
from reportlab.lib.pagesizes import A4
from reportlab.lib.styles import ParagraphStyle
from reportlab.lib.utils import ImageReader
from reportlab.pdfbase import pdfmetrics
from reportlab.pdfbase.ttfonts import TTFont
from reportlab.pdfgen import canvas
from reportlab.platypus import Paragraph

ROOT = Path(__file__).resolve().parent.parent
SCREENSHOTS = ROOT / 'docs/screenshots'
SITE = 'https://jackerkun.github.io/PhotoFrame/'
WIDTH, HEIGHT = A4
MARGIN = 37
CONTENT = WIDTH - 2 * MARGIN
FONT_CANDIDATES = (
    '/System/Library/Fonts/Supplemental/Arial Unicode.ttf',
    '/usr/share/fonts/truetype/arphic/uming.ttc',
)
SYSTEM_FONTS = Path('/System/Library/Fonts/Supplemental')

PAPER = '#f8f4ec'
WHITE = '#fffcf7'
INK = '#28332e'
MUTED = '#535e56'
LINE = '#d8d2c5'
ACCENT = '#8a422f'
DARK = '#202c28'
PALE = '#eee5d6'
LIGHT_INK = '#fffbef'
PAGES = (
    ('cover', 'PhotoFrame 图解使用说明'),
    ('quick_start', '快速开始'),
    ('contents', '功能目录'),
    ('workspace', '电脑工作区与快捷键'),
    ('instant_paper', '宝丽来与拍立得'),
    ('presets', '画幅选择与预设管理'),
    ('film', '135 与 120 胶片边框'),
    ('composition', '照片构图'),
    ('border', '边框与画布材质'),
    ('titles', '文字、EXIF 与模板'),
    ('mobile', '手机编辑'),
    ('decoration', '贴图与图层'),
    ('maps', '地图叠层'),
    ('collage', '新建拼图'),
    ('collage_layout', '自动排版与格子编辑'),
    ('collage_book', '摄影组图、版式与多页拼图'),
    ('batch', '多图同步与批量流程'),
    ('studio_style', '配色、字体与签名'),
    ('picks', '选片与处理范围'),
    ('project', '工程文件与本机草稿'),
    ('contact_sheet', '胶卷联系表'),
    ('recipes', '多规格导出'),
    ('carousel', '连续多页与切页导出'),
    ('export', '导出格式与成品尺寸'),
    ('minitool', '小红书版'),
)
PAGE_NUMBERS = {key: (index, label) for index, (key, label) in enumerate(PAGES, 1)}


class Guide:
    def __init__(self, output):
        self.pdf = canvas.Canvas(str(output), pagesize=A4, pageCompression=1,
                                 initialFontName='Guide', lang='zh-CN')
        self.pdf.setTitle('PhotoFrame 图解使用说明')
        self.pdf.setAuthor('PhotoFrame')
        self.images = {}

    def box(self, x, top, width, height, fill, stroke=None, radius=0):
        self.pdf.setFillColor(HexColor(fill))
        if stroke:
            self.pdf.setStrokeColor(HexColor(stroke))
            self.pdf.setLineWidth(0.65)
        y = HEIGHT - top - height
        if radius:
            self.pdf.roundRect(x, y, width, height, radius, fill=1, stroke=int(bool(stroke)))
        else:
            self.pdf.rect(x, y, width, height, fill=1, stroke=int(bool(stroke)))

    def rule(self, top, color=LINE, x=MARGIN, width=CONTENT):
        self.pdf.setStrokeColor(HexColor(color))
        self.pdf.setLineWidth(0.65)
        self.pdf.line(x, HEIGHT - top, x + width, HEIGHT - top)

    def text(self, value, x, top, size=12, color=INK, *, face='Guide', align='left'):
        self.pdf.setFont(face, size)
        self.pdf.setFillColor(HexColor(color))
        draw = {
            'left': self.pdf.drawString,
            'center': self.pdf.drawCentredString,
            'right': self.pdf.drawRightString,
        }[align]
        draw(x, HEIGHT - top - size, value)

    def paragraph(self, value, x, top, width, *, size=12, color=MUTED, max_height=70):
        style = ParagraphStyle('GuideText', fontName='Guide', fontSize=size,
                               leading=size * 1.5, textColor=HexColor(color), wordWrap='CJK')
        block = Paragraph(escape(value), style)
        _, height = block.wrap(width, max_height)
        if height > max_height:
            raise ValueError(f'Text exceeds its layout: {value}')
        block.drawOn(self.pdf, x, HEIGHT - top - height)

    def image_data(self, name):
        if name not in self.images:
            path = SCREENSHOTS / name
            if path.suffix == '.jpg':
                photo = ImageReader(str(path))
            else:
                encoded = BytesIO()
                with Image.open(path) as original:
                    original.convert('RGB').save(encoded, 'JPEG', quality=91, optimize=True)
                encoded.seek(0)
                photo = ImageReader(encoded)
            self.images[name] = photo
        return self.images[name]

    def picture(self, name, x, top, width, height, *, frame=None):
        image = self.image_data(name)
        image_width, image_height = image.getSize()
        scale = min(width / image_width, height / image_height)
        w, h = image_width * scale, image_height * scale
        left = x + (width - w) / 2
        image_top = top + (height - h) / 2
        if frame:
            self.box(left - 0.85, image_top - 0.85, w + 1.7, h + 1.7, frame, frame)
        self.pdf.drawImage(image, left, HEIGHT - image_top - h, width=w, height=h)
        return image_top + h

    def page(self, key, label, number):
        dark = key == 'film'
        self.box(0, 0, WIDTH, HEIGHT, DARK if dark else PAPER)
        self.pdf.bookmarkPage(key)
        self.pdf.addOutlineEntry(label, key)
        ink = LIGHT_INK if dark else INK
        rule = '#69756b' if dark else LINE
        self.text('PhotoFrame', MARGIN, 26, 18, ink, face='GuideDisplay')
        self.text('图解使用说明', WIDTH - MARGIN, 32, 10, ink, align='right')
        self.rule(57, rule)
        self.rule(801, rule)
        self.text(label, MARGIN, 809, 9, ink)
        self.text(f'{number:02d}', WIDTH - MARGIN, 807, 11, ink, face='GuideBold', align='right')

    def heading(self, title, info, *, dark=False):
        self.text(title, MARGIN, 78, 33, LIGHT_INK if dark else INK)
        self.paragraph(info, MARGIN, 128, CONTENT,
                       size=12.5, color='#ded4c4' if dark else MUTED, max_height=46)

    def note(self, title, content, x, top, width, *, highlight=ACCENT, max_height=59):
        self.text(title, x, top, 15, highlight)
        self.paragraph(content, x, top + 25, width, max_height=max_height)

    def link(self, x, top, width, height, *, compact=False):
        self.box(x, top, width, height, DARK, radius=8)
        self.text('打开 PhotoFrame 网页版', x + width / 2, top + (9 if compact else 12),
                  17, LIGHT_INK, align='center')
        self.text(SITE, x + width / 2, top + (34 if compact else 42),
                  11, '#e6dac5', align='center')
        self.pdf.linkURL(SITE, (x, HEIGHT - top - height, x + width, HEIGHT - top),
                         relative=0, thickness=0)

    def walkthrough(self, title, intro, figures, entries, *, tip=None):
        self.heading(title, intro)
        rows = (len(entries) + 1) // 2
        figure_height = 286 if rows == 3 else 325
        gap = 16
        figure_width = (CONTENT - gap * (len(figures) - 1)) / len(figures)
        for index, (name, caption) in enumerate(figures):
            x = MARGIN + index * (figure_width + gap)
            bottom = self.picture(name, x, 170, figure_width, figure_height, frame='#c2b9aa')
            self.text(caption, x + figure_width / 2, bottom + 9, 10, MUTED, align='center')

        notes_top = 170 + figure_height + 42
        notes_end = 732 if tip else 786
        row_height = (notes_end - notes_top) / rows
        column_gap = 21
        column_width = (CONTENT - column_gap) / 2
        for index, (heading, instructions) in enumerate(entries):
            row, column = divmod(index, 2)
            x = MARGIN + column * (column_width + column_gap)
            top = notes_top + row * row_height
            self.rule(top, x=x, width=column_width)
            self.text(heading, x, top + 9, 14, ACCENT)
            self.paragraph(instructions, x, top + 32, column_width, size=11.5,
                           max_height=row_height - 34)
        if tip:
            self.box(MARGIN, 742, CONTENT, 45, PALE, radius=6)
            self.paragraph(tip, MARGIN + 13, 753, CONTENT - 26, size=10.5, max_height=32)

    def cover(self):
        self.text('给照片换张相纸', MARGIN, 80, 45)
        self.text('宝丽来  /  拍立得  /  135 与 120 胶片边框', MARGIN, 146, 15, ACCENT)
        self.link(MARGIN, 185, CONTENT, 69)
        self.box(MARGIN, 281, CONTENT, 425, '#ede3d5', radius=9)
        x = MARGIN + 20
        self.picture('guide/polaroid-caption.jpg', x, 306, 277, 352, frame='#d1c2ab')
        self.text('宝丽来 · 经典白框', x + 138, 664, 13, align='center')
        side = MARGIN + 320
        self.picture('guide/instax-mini.jpg', side, 306, 167, 196, frame='#cbbdb6')
        self.text('拍立得 · Mini', side + 83, 507, 11, align='center')
        self.picture('guide/film-135.jpg', side, 538, 167, 124, frame='#9a8a72')
        self.text('135 · 胶片边框', side + 83, 670, 11, align='center')
        self.paragraph('同一张生成的示例照片，由 PhotoFrame 实际导出三种边框。',
                       MARGIN, 725, CONTENT, size=11, max_height=28)
        self.paragraph('图解使用当前项目的界面，GitHub Pages 会随发布版本更新。',
                       MARGIN, 750, CONTENT, size=10.5, max_height=26)

    def quick_start(self):
        self.heading('三步做出第一张', '从相册选图，换上喜欢的边框，再保存成品。')
        gap = 12
        cell = (CONTENT - 2 * gap) / 3
        steps = (
            ('quick-import.jpg', '选照片', '点「选择照片」，电脑上也可把照片拖进页面。'),
            ('quick-preset.jpg', '套用预设', '打开「预设」，选宝丽来、拍立得或胶片边框。'),
            ('quick-save.jpg', '保存成品', '选 JPEG 或 PNG，再点「保存当前照片」。'),
        )
        for index, (photo, title, description) in enumerate(steps):
            x = MARGIN + index * (cell + gap)
            self.picture(f'guide/{photo}', x, 182, cell, 386, frame='#b7b3a8')
            self.text(f'{index + 1:02d}', x, 583, 11, ACCENT, face='GuideBold')
            self.text(title, x, 603, 18)
            self.paragraph(description, x, 635, cell - 4, max_height=68)
        self.box(MARGIN, 715, CONTENT, 56, PALE, radius=7)
        self.paragraph('想给照片加一句话，在「信息」里填主标题和副标题。',
                       MARGIN + 16, 731, CONTENT - 32, max_height=32)

    def contents(self):
        self.heading('想做什么，直接翻到那页', '点击下方条目可跳转，也可用 PDF 阅读器的书签查找功能。')
        self.picture('instant-paper-samples.webp', MARGIN, 158, CONTENT, 147)
        columns = (
            ('入门与预设', ('quick_start', 'workspace', 'instant_paper', 'presets', 'film', 'mobile')),
            ('单张编辑', ('composition', 'border', 'titles', 'decoration', 'maps')),
            ('组图与作品工具', ('collage', 'collage_layout', 'collage_book', 'batch', 'studio_style', 'picks')),
            ('导出与备份', ('project', 'contact_sheet', 'recipes', 'carousel', 'export', 'minitool')),
        )
        gap = 23
        column_width = (CONTENT - gap) / 2
        for index, (heading, keys) in enumerate(columns):
            row, column = divmod(index, 2)
            x = MARGIN + column * (column_width + gap)
            top = 321 + row * 227
            self.text(heading, x, top, 17, ACCENT)
            self.rule(top + 29, x=x, width=column_width)
            for step, key in enumerate(keys):
                number, label = PAGE_NUMBERS[key]
                item_top = top + 38 + step * 26
                self.text(label, x, item_top, 11.5)
                self.text(f'{number:02d}', x + column_width, item_top, 11,
                          MUTED, face='GuideBold', align='right')
                self.pdf.linkRect(label, key,
                                  (x, HEIGHT - item_top - 23, x + column_width, HEIGHT - item_top + 2),
                                  relative=0, thickness=0)

    def workspace(self):
        self.walkthrough(
            '认识电脑上的编辑工作区',
            '左侧设置当前照片，中间看成品，下方胶片条管理已导入的照片。',
            [('guide/desktop-workspace.jpg', '当前电脑工作区')],
            [
                ('导入与继续添加', '拖入照片或点「选择照片」，胶片条末尾的＋可继续添加。支持 JPEG、PNG、TIFF、HEIC 等，最多 72 张。'),
                ('预览缩放', '用画布下方的＋、−和「适应画布」改变预览。放大后可开启抓手，拖动画布查看细节。'),
                ('对比与切换', '按住顶部的眼睛图标查看原图，松开回到编辑。胶片条可横向滚动，聚焦后用左右键切图。'),
                ('四种界面主题', '顶部调色盘可切换影棚白、暗房黑、暖调纸张和深夜蓝。主题用于编辑界面。'),
                ('撤销、重做与搜索', 'Ctrl / ⌘ + Z 撤销，Shift + Ctrl / ⌘ + Z 或 Ctrl / ⌘ + Y 重做。按 / 聚焦预设搜索。'),
                ('确认与退出', '构图时 Enter 确认，Esc 取消或关闭上层面板。文字工具中方向键微调，按 Shift 移动更快。'),
            ],
        )

    def instant_paper(self):
        self.heading('挑一张喜欢的相纸', '「预设」里分开显示宝丽来与拍立得。按品牌、规格或版名搜索。')
        self.text('宝丽来  Polaroid', MARGIN, 177, 17, ACCENT)
        columns = (
            ('polaroid-caption.jpg', '经典白框'),
            ('polaroid-round.jpg', '白框圆窗'),
            ('polaroid-gold.jpg', '金色时刻'),
        )
        width = (CONTENT - 2 * 18) / 3
        for index, (name, label) in enumerate(columns):
            x = MARGIN + index * (width + 18)
            self.picture(f'guide/{name}', x, 213, width, 197, frame='#c9bfb0')
            self.text(label, x + width / 2, 418, 12, align='center')
        self.rule(449)
        self.text('拍立得  instax', MARGIN, 460, 17, ACCENT)
        formats = (
            ('instax-mini.jpg', 'Mini · 竖幅'),
            ('instax-square.jpg', 'Square · 方幅'),
            ('instax-wide.jpg', 'Wide · 宽幅'),
        )
        for index, (name, label) in enumerate(formats):
            x = MARGIN + index * (width + 18)
            self.picture(f'guide/{name}', x, 500, width, 211, frame='#c9bfb0')
            self.text(label, x + width / 2, 718, 12, align='center')
        self.paragraph('宝丽来还有 Go、Spectra 和 8×10。选好相纸后，可再用「调整构图」移动照片。',
                       MARGIN, 754, CONTENT, max_height=26)

    def presets(self):
        self.walkthrough(
            '选画幅，保存自己的样式',
            '预设可以是画幅比例、完整的相纸样式，也可以是自己保存的编辑参数。',
            [('guide/desktop-workspace.jpg', '分类、相纸规格筛选与当前卡片')],
            [
                ('常用画幅', '135 横竖幅、120 的 645 / 66 / 67 / 69、XPan 与 612 / 617 宽幅，以及社交和冲印尺寸。'),
                ('查找与收藏', '可按画幅、中文别名或版名搜索。点卡片上的星标加入收藏，也可用「适合当前」和「最近使用」筛选。'),
                ('管理预设卡片', '电脑上将鼠标移到预设卡片，点「…」可重命名。内置项可隐藏，自定义项可删除。'),
                ('保存与换设备', '调好当前画幅、边框和文字后，点「将当前参数保存为预设」。用「导出预设」备份 JSON，再用「导入预设」恢复。'),
            ],
            tip='预设 JSON 侧重样式和管理记录。要连同原图和作品一起保留，请用完整工程。',
        )

    def film(self):
        self.heading('把齿孔和边字留下', '打开「预设 → 胶片边框」，可以搜 Portra 400、富士或其他胶卷名。', dark=True)
        for top, name, number, title, description in (
            (186, 'film-135.jpg', '135', '模拟齿孔', '可换齿孔颜色和帧号。两条边字可分别编辑，横图在上下侧，竖图在左右侧。'),
            (475, 'film-120.jpg', '120', '连续片边', '支持深色片基、浅色扫描或电影扫描。目录可按规格及负片、反转片等片种筛选。'),
        ):
            self.picture(f'guide/{name}', MARGIN, top, 352, 261, frame='#778173')
            self.text(number, MARGIN + 374, top + 35, 49, '#efb093', face='GuideDisplay')
            self.text(title, MARGIN + 374, top + 102, 17, LIGHT_INK)
            self.paragraph(description, MARGIN + 374, top + 135, CONTENT - 374,
                           size=12, color='#ded4c4', max_height=73)
        self.paragraph('边字可混用文字和变量，例如 {stock} · {frame} · {camera} · {shutter} · {iso}。换回普通边框时，点「移除胶片边框」。',
                       MARGIN, 747, CONTENT, size=11, color='#ded4c4', max_height=38)

    def mobile(self):
        self.heading('在手机上边调边看', '横滑选相纸，拖动滑杆时，照片和文字效果就在上方。')
        self.picture('mobile-preset-tools.webp', MARGIN, 176, CONTENT, 488)
        gap = 20
        column = (CONTENT - gap) / 2
        self.note('横滑预设', '点底部「预设」即可浏览。点搜索图标可按品牌、规格或名称查找。',
                  MARGIN, 682, column)
        self.note('即时调整', '点「边框」调留白。点文字图标调主标题、副标题或整组字号。「更多设置」打开细项。',
                  MARGIN + column + gap, 682, column)
        self.paragraph('顶部照片数量按钮可收起照片列表。拼图中用「画布 / 照片 / 排版与样式」切面板。',
                       MARGIN, 765, CONTENT, size=11, max_height=30)

    def composition(self):
        self.heading('给照片留出刚好的白边', '先定照片在相纸里的位置，再调留白和文字。')
        self.picture('crop-editor.webp', MARGIN, 170, CONTENT, 319, frame='#bcb7a8')
        self.note('调整构图', '点裁切图标，拖动照片取景。电脑用滚轮缩放、方向键微调，手机用双指捏合。',
                  MARGIN, 503, CONTENT, max_height=41)
        self.rule(572)
        self.picture('border-editor.webp', MARGIN, 588, 273, 176, frame='#bcb7a8')
        self.note('旋转、翻转和重置', '可左右各转 90°，也可水平或垂直翻转。已有裁切会随照片变换。点「重置居中」可回到居中取景。',
                  MARGIN + 288, 603, CONTENT - 288)
        self.paragraph('点「完成构图」或按 Enter 应用。按 Esc 可取消这次构图调整。',
                       MARGIN + 288, 703, CONTENT - 288, size=11.5, max_height=66)

    def border(self):
        self.walkthrough(
            '精调边框与画布材质',
            '电脑上打开「边框&字体」，先定背景，再分别调留白、圆角、描边与投影。',
            [('border-editor.webp', '艺术纸纹、边框尺寸与画布调整句柄')],
            [
                ('背景快捷样式', '试用画廊白、艺术纸、炭黑或日落渐变。也可选纯色、线性或径向渐变，调配颜色和方向。'),
                ('纸纹与图案', '艺术纸、亚麻、胶片颗粒和网点可调强度与尺度。即时相纸可切回「相纸原纹」。'),
                ('四边与圆角', '四边按照片短边的百分比计算。单边分别输入，也可拖边和角改变留白及圆角。'),
                ('预览上的对齐工具', '点「调整边框」，可拖动内外框。按需打开三分网格与吸附，或用各方向对齐按钮。'),
                ('描边与景深', '在「照片边缘与景深」设描边宽度、颜色、实线或双线，并调照片投影。'),
                ('在照片上自动取色', '点背景里的「从照片自动配色」，可进入作品工具并将选中的色块用于边框。'),
            ],
        )

    def titles(self):
        self.walkthrough(
            '排好文字，按需引用 EXIF',
            '「信息」负责文字内容和拍摄资料，「边框&字体」负责排版和位置。',
            [('guide/desktop-title.jpg', '主副标题与展开的照片资料')],
            [
                ('文字或模板', '直接填写主标题、副标题会优先显示。点「使用模板」可切回自动信息。宝丽来的留白也支持题字。'),
                ('照片资料与空值', '可补地点、相机、胶卷、日期。模板 {camera} / {film} 有一项便只显示那项，两项空就留白。'),
                ('常用模板变量', '{location}、{date}、{camera}、{film}、{lens}、{aperture}、{shutter} 和 {iso}。'),
                ('字体与排版', '主副标题可独立改字体、字号、颜色、行距与对齐。用「添加文字行」可增加独立文字。'),
                ('高级文字样式', '按需调整字重、斜体、字距、不透明度、旋转、描边和阴影。先在成品比例下检查可读性。'),
                ('画布上移动文字', '点「文字工具」，可拖动位置并使用变换句柄。方向键可微调，Shift 加速，或用面板重置位置。'),
            ],
        )

    def collage(self):
        self.heading('把几张照片排成一页', '点顶部拼图图标，按样式、照片、排版的顺序完成作品。')
        self.text('01  选样式，再选择参加拼图的照片', MARGIN, 174, 14, ACCENT)
        self.picture('collage-start.webp', MARGIN, 204, CONTENT, 241, frame='#bcb7a8')
        self.text('02  调整格子、留白和标题', MARGIN, 470, 14, ACCENT)
        self.picture('collage-studio.webp', MARGIN, 500, CONTENT, 244, frame='#bcb7a8')
        self.paragraph('可在入口点「继续上次拼图」。新建时，按照片角标调整顺序，选够张数后点「开始编辑」。',
                       MARGIN, 762, CONTENT, size=11, max_height=26)

    def decoration(self):
        self.walkthrough(
            '加贴图，排好前后层次',
            '在「贴图」里可搜索胶卷、相机、胶带和装饰，也能导入个人素材。',
            [('sticker-library.webp', '相机贴图库与当前贴图设置')],
            [
                ('添加与导入', '点素材居中添加，电脑也可拖到画布指定位置。个人贴图支持 PNG、JPEG、WebP、SVG，单个最大 5 MB。'),
                ('移动与变换', '拖动贴图调整位置，拖角缩放，用旋转柄转动。也可用检查区的滑杆设置大小、角度及透明度。'),
                ('外观与前后层', '可给贴图添加描边或阴影，复制选中贴图，或上移和下移图层。Delete 可删除当前贴图。'),
                ('区分不同素材', '相机矢量插画和实物透明抠图分开显示。选中实物贴图可查看照片来源与许可。'),
            ],
            tip='地图也是可移动的叠层。它在画布上的大小和地图覆盖的地理范围可以分别调整。',
        )

    def maps(self):
        self.walkthrough(
            '把拍摄地点放进画面',
            '打开「贴图 → 地图叠层」，在山地等高线和城市街道之间选择。',
            [('terrain-map.webp', '山地等高线'), ('city-map.webp', '城市街道与水系')],
            [
                ('选择地点', '可直接加载 Val di Funes 或圣彼得堡样例。查新地点时，搜索地名、输入坐标或读取照片 GPS。'),
                ('调整地图范围与红点', '地图宽度控制覆盖的地理范围。在小地图上点击移动红点，照片上的叠层仍可独立移动或缩放。'),
                ('调整线条和背景', '选透明或自定义底色，调底色透明度、线条明暗和下缘渐隐。浅色留白可搭配深色地图线。'),
                ('显示拍摄标注', '按需显示经纬度、比例尺和指北针。山地还可显示海拔。内置样例可离线，查询新范围需要联网。'),
            ],
            tip='预览和导出共用地图布局，导出时会按成品尺寸重绘。',
        )

    def collage_layout(self):
        self.walkthrough(
            '用真实照片生成排版候选',
            '在拼图工作台左侧勾选参与排版的照片，再从右侧选择排版方式。',
            [('guide/desktop-collage-auto.jpg', '自动排版候选、照片库和画布')],
            [
                ('自动排版', '选「尽量保留完整照片」「裁切铺满画布」或「突出主图」，点「生成 / 换一批方案」，再点候选应用。'),
                ('原比例拼接', '纵向长图统一宽度，横向拼接统一高度。多行画廊可设每行 2–6 张，支持混合横图与竖图。'),
                ('主图、锁定与适配', '点格子可设为主图或锁定。锁定区域在重新排版时保留。每格可选「完整显示」或「裁切铺满」。'),
                ('调整格子与分隔线', '在「构图 / 分隔线」模式拖照片取景，滚轮缩放，拖虚线调整格子。支持左右或上下分格。'),
                ('换图、交换与合并', '双击格子换图，或切到「交换照片」拖动两格。相邻格有完整共同边时可合并，保留先选格的照片。'),
                ('继续微调', '可切换内置布局并保留照片、文字和构图焦点。多余照片留在图库。拼图区有独立撤销与重做。'),
            ],
        )

    def collage_book(self):
        self.walkthrough(
            '从一页拼图做成整组作品',
            '在右侧找「摄影组图与版式库」「多页作品与导出」，底部页面条控制作品顺序。',
            [('guide/desktop-collage-pages.jpg', '已有两页作品，右侧为重新分页与导出')],
            [
                ('为格子加边框', '可用原始照片、继承各图当前编辑、统一白边或统一胶片边框。继承样式后再改原图，需要重新应用。'),
                ('标题、图注与版式', '为页面设主副标题。图注跟随照片，可按文件名、顺序编号或 EXIF 生成。可保存最多 30 个版式复用。'),
                ('页面管理', '在底部新增、复制、删除页面。电脑可拖动排序，手机可用前移、后移。最多 72 页，每页最多 72 格。'),
                ('重排与统一样式', '按每页照片数重新分页，可自动加封面与结束页。画布比例、间距、背景和字体可应用到所有页。'),
                ('导出页或横向长卷', '顶部导出当前页。全部页 ZIP 可设长边 320–12000 px。同一比例的页面可拼成横向长卷。'),
                ('送入连续多页', '点「将本页布局加入连续轮播」，把整页作为组合元素继续跨页排版。要改内部格子可回拼图工作台。'),
            ],
        )

    def batch(self):
        self.walkthrough(
            '同一组照片，统一编辑风格',
            '先把一张调成样板，再点击顶部批量导出左侧的双向箭头「批量同步」。',
            [('batch-sync.webp', '选择目标照片和要同步的项目')],
            [
                ('选择同步目标', '可以同步到后续照片、已选照片或全部其他照片。电脑在胶片条用 Ctrl / ⌘ 多选，Shift 连选。'),
                ('同步风格', '默认同步画幅、边框、文字样式与贴图，保留目标照片自己的文字与裁切。先检查预览和目标数量。'),
                ('同步文字或裁切', '整组确实需要统一时，再勾选「文字内容」或「构图裁切」。整次同步可以一次撤销。'),
                ('批量处理成品', '按照片自己的预设输出。普通「批量导出 ZIP」处理全部照片，按选片范围交付可用多规格导出。'),
            ],
            tip='同步之后仍可逐张补文字、改裁切或换预设。',
        )

    def studio_style(self):
        self.walkthrough(
            '配色、字体和签名可以复用',
            '点顶部四格图标打开「作品工具 → 配色与签名」，先确认处理范围。',
            [('guide/desktop-style.jpg', '取色、我的字体与签名样式')],
            [
                ('从照片提取主色', '选参考照片后点「提取照片配色」，从最多六个色块中选一个。边框可做主色、浅色留白或深色展览。'),
                ('同色或逐张取色', '可整组使用当前选色，也可让每张分别取色。按需同步文字与描边，再点「应用配色」。'),
                ('导入字体', '在「我的字体」导入 TTF、OTF、WOFF 或 WOFF2，单个最大 20 MB。导入字体会进入文字字体列表。'),
                ('保存签名', '先在原编辑区调好模板、字体、字号和位置，再给签名取名保存。应用签名会替换范围内的文字设置。'),
            ],
            tip='签名模板仍使用各张照片自己的信息。导入字体、签名和自定义素材可随完整工程保存。',
        )

    def picks(self):
        self.walkthrough(
            '选片与交付范围',
            '在「作品工具 → 选片」给照片加保留、待定或排除标记。',
            [('guide/desktop-picks.jpg', '不同照片的选片标记与处理范围')],
            [
                ('单张标记', '点缩略图可切换当前照片。各卡片下拉框可以单独改标记，新照片默认待定。'),
                ('批量标记', '先选处理范围，再点批量标记按钮。范围可选全部照片、仅保留、仅待定或胶片条已选。'),
                ('筛列表与选范围', '「胶片条筛选」只影响显示。配色、签名、联系表、多规格和自动排版按窗口顶部的处理范围执行。'),
                ('只交付保留照片', '把处理范围设成「仅保留」，再做联系表或多规格导出。标记会随本机会话和完整工程保存。'),
            ],
            tip='「排除」是选片标记，原片仍在项目中，可在之后重新纳入。',
        )

    def project(self):
        self.walkthrough(
            '备份工程，换设备继续编辑',
            '在「作品工具 → 工程」可以下载或打开 .photoframe 文件。',
            [('guide/desktop-project.jpg', '保存与打开完整工程')],
            [
                ('保存完整工程', '点「保存 .photoframe 工程」。文件包含原图、文字与贴图、导入字体、签名、版式、多页和导出设置。'),
                ('打开并检查', '点「选择工程文件」，看检查摘要，再点「打开已检查的工程」。打开时会替换当前工作区，先备份正在做的项目。'),
                ('同一浏览器恢复', '同一站点和浏览器会记住本机草稿。打开「在本机恢复原始照片」可让成组照片也随草稿恢复。'),
                ('只备份样式', '「导出预设」生成 JSON，适合保留自定义预设及管理记录。它和完整工程都可在另一台电脑上导入。'),
                ('查看与清理本机存储', '导出面板显示占用。用顶部清空按钮可删除会话中的照片，跨设备前可先保存工程文件。'),
                ('文件大小与原片资料', '工程文件及解压后数据上限为 1 GB，浏览器内存也会影响打开。工程保留原图和原始元数据。'),
            ],
        )

    def contact_sheet(self):
        self.walkthrough(
            '给一组照片做胶卷联系表',
            '在「作品工具 → 联系表」排出带编号、选片标记和拍摄信息的缩略图总览。',
            [('guide/desktop-contact.jpg', '联系表设置和预览入口'),
             ('guide/contact-sample.jpg', '胶片收藏样式的实际预览')],
            [
                ('选择参与照片', '在顶部选处理范围。要只放选中的好照片，先在「选片」标记保留，再选「仅保留」。'),
                ('设标题、行列和风格', '每页的行数、列数都可设 2–8。可用「简洁选片」或「胶片收藏」，超出一页时自动分页。'),
                ('显示拍摄信息', '按需显示文件名、日期和器材。编号与选片标记始终可见。更改设置后再点「预览首页」。'),
                ('选择成品格式', '「导出 JPG」下载按页打包的 ZIP，「导出 PDF」下载多页文档，适合保存或交付。'),
            ],
            tip='PDF 内的联系表是图片页面。导出前先检查每页行列是否让照片和图注足够清楚。',
        )

    def recipes(self):
        self.walkthrough(
            '一组照片，一次交付多个尺寸',
            '在「作品工具 → 多规格导出」勾选计划交付的方案，再预览裁切和文件大小。',
            [('guide/desktop-recipes.jpg', '方案、格式与文件大小选项')],
            [
                ('编排导出方案', '可添加、命名、删除方案，最多 12 个。每个方案分别设置宽、高与适配方式。'),
                ('留白或裁切填满', '「完整留白」补背景以保留成品，「裁切填满」裁去超出画幅的部分。宽为 0 时按原比例导出。'),
                ('预览与独立裁切', '在胶片条切换照片，选预览方案，用水平与垂直滑块调整位置，再点「预览并估算大小」。'),
                ('格式和大小上限', '选 JPEG 或 PNG。JPEG 上限以 MB 计，0 为不限，超限会先降质量，必要时降尺寸。'),
                ('拍摄信息附档', '可随包附独立 JSON，并选择是否含 GPS。成品图片会重新编码，原始 EXIF 和 GPS 不会写入图像。'),
                ('检查输出清单', '「导出所选方案 ZIP」按方案分文件夹，下附实际像素尺寸与大小记录。处理范围可只选保留照片。'),
            ],
        )

    def carousel(self):
        self.walkthrough(
            '让照片与文字跨过页边界',
            '打开「作品工具 → 连续多页」，一张长画布可切成连续的多张作品。',
            [('guide/desktop-carousel.jpg', '照片跨页，参考线和元素编辑区')],
            [
                ('先定每页规格', '支持 2–10 页。单页宽 320–2400 px、高 320–3000 px，可设画布背景和显示参考线。'),
                ('放入照片、文字和拼图', '点「当前照片」或「文字」加元素。自动排版使用处理范围内的照片，会替换原有多页元素。'),
                ('拖动与精确对齐', '取消「滑动浏览」后可拖动元素跨页。下方可分别输入横纵坐标、宽高、旋转、适配和字体。'),
                ('浏览与图层', '用前后按钮翻页，或勾上「滑动浏览」查看长画布。元素可上移、下移或从排版里删除。'),
                ('切页输出', '点「切页导出 ZIP」，得到按页号排列的 JPEG。参考线和选中框只在编辑时显示。'),
                ('带着排版继续做', '连续多页会随本机会话与工程保留。拼图页可先加入轮播，然后作为组合元素缩放或跨页摆放。'),
            ],
        )

    def export(self):
        self.walkthrough(
            '保存成品，核对尺寸与格式',
            '预览确认后，在「导出」选择格式、质量和照片长边。',
            [('export.webp', '文件格式、质量、长边、模板和成品尺寸')],
            [
                ('单张和批量 ZIP', '点保存图标下载 JPEG 或 PNG。批量导出按各图预设处理，有进度、取消和失败后仅重试失败项。'),
                ('质量与长边', 'JPEG 质量可设 70–100%。可用原分辨率，或设 1500 / 2400 / 3000 / 4500 / 6000 px。'),
                ('为何成品可能更大', '长边指照片区域，边框会扩大成品画布。原分辨率模式按实际保留的照片区域渲染。'),
                ('文件名与元数据', '文件名模板可用 {name}、{date}、{camera}、{index}。导出重新编码，画面上的文字仍会保留。'),
                ('联网与离线使用', '网页版成功加载并缓存后，可离线编辑已缓存资源。查询新地图范围需要联网。'),
                ('导入失败或导出过大', '解码受文件编码和内存影响。可先转成 JPEG / PNG，或降低长边像素、减少同批照片数。'),
            ],
        )

    def minitool(self):
        self.heading('小红书版怎么保存照片', '相册选图、套预设、填写文字的操作与手机网页版相同。')
        self.picture('mobile-minitool.webp', MARGIN, 181, 217, 481, frame='#bcb7a8')
        x = MARGIN + 236
        width = CONTENT - 236
        self.note('保存到系统相册', '点右上角保存当前图片，批量会逐张保存。首次保存可能弹出相册授权。',
                  x, 211, width)
        self.note('图片交付', '联系表、多规格、拼图和连续多页在容器版保存为图片。工程、字体导入和 PDF 交付可在网页版使用。',
                  x, 337, width, max_height=80)
        self.note('草稿、地图和兼容性', '原图与编辑草稿在本机恢复。地图提供两个离线样例。HEIC 解码失败时可转为 JPEG。',
                  x, 480, width, max_height=76)
        self.paragraph('保存到相册需客户端 9.42 或以上，本机原图和草稿恢复需 9.49 或以上。',
                       MARGIN, 670, CONTENT, size=11, max_height=31)
        self.link(MARGIN, 710, CONTENT, 61, compact=True)

    def build(self):
        for key, (number, label) in PAGE_NUMBERS.items():
            self.page(key, label, number)
            getattr(self, key)()
            self.pdf.showPage()
        self.pdf.save()


def main():
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument('--font', default=os.environ.get('PHOTOFRAME_DOC_FONT'))
    parser.add_argument('--output', type=Path, default=ROOT / 'docs/PhotoFrame-使用说明.pdf')
    args = parser.parse_args()
    font = args.font or next((path for path in FONT_CANDIDATES if Path(path).exists()), None)
    if not font:
        parser.error('Pass --font with a Chinese-capable TrueType font.')
    pdfmetrics.registerFont(TTFont('Guide', font))
    for face, name in (('GuideDisplay', 'Georgia Bold.ttf'), ('GuideBold', 'Arial Bold.ttf')):
        system_font = SYSTEM_FONTS / name
        pdfmetrics.registerFont(TTFont(face, str(system_font) if system_font.is_file() else font))
    destination = args.output.resolve()
    Guide(destination).build()
    print(destination)


if __name__ == '__main__':
    main()
