import gc

class RenderSession:
    def __init__(self):
        self.figure = None
        self.data = None
        self.previous = None

    def release(self):
        if self.figure is not None:
            self.figure.clear()
            self.figure = None
        self.previous = None
        gc.collect()

    @staticmethod
    def base_style(settings):
        # Anything except stroke color and thickness changes the layout/artists.
        shape = {k: v for k, v in settings.items() if k not in ("lw", "options", "palette")}
        shape["options"] = {}
        for key, opt in settings["options"].items():
            rest = {k: v for k, v in opt.items() if k not in ("lw", "color")}
            if rest:
                shape["options"][key] = rest
        return shape

    def restyle(self, s, pixels):
        from renderer import color

        fig = self.figure
        if fig is None or self.previous != (self.base_style(s), pixels):
            return False
        if s["kind"] != "꺾은선" or s["trend"] != "없음" or s["error"] != "없음":
            return False
        series = self.data["series"]
        if any(d["opt"].get("error", "없음") != "없음" for d in series):
            return False
        offsets = [0, 0]
        legend = fig.axes[0].get_legend()
        handles = legend.legend_handles if legend else []
        if len(handles) not in (0, len(series)):
            return False
        for i, d in enumerate(series):
            o = d["opt"]
            pos = int(bool(o.get("right")))
            axis = fig.axes[pos]
            if offsets[pos] >= len(axis.lines):
                return False
            line = axis.lines[offsets[pos]]
            offsets[pos] += 1
            width = o.get("lw", s["lw"])
            shade = color(s, i, o)
            for artist in [line, handles[i]] if handles else [line]:
                artist.set_linewidth(width)
                artist.set_markersize(width + 4)
                artist.set_color(shade)
        return True

    def draw(self, settings, pixels, data, meta):
        from matplotlib import rc_context
        from matplotlib.backends.backend_agg import FigureCanvasAgg
        from renderer import dimensions, render

        w, h = dimensions(settings)
        if max(w, h) > 100 or min(w, h) < 0.8:
            raise ValueError("출력 크기는 각 변 0.8~100인치 범위에서 지정해 주세요.")
        if data is not None:
            self.data = data
            self.previous = None
        for item, (name, options) in zip(self.data["series"], meta, strict=True):
            item.update(name=name, opt=options)
        reuse = self.restyle(settings, pixels)
        if not reuse:
            self.release()
            opts = dict(settings, _preview_blocks=max(640, int(pixels * 0.65)))
            self.figure = render(self.data, opts, min(pixels / w, 960 / h))
            FigureCanvasAgg(self.figure)
            self.previous = (self.base_style(settings), pixels)
        canvas = self.figure.canvas
        with rc_context({"agg.path.chunksize": 500}):
            canvas.draw()
        width, height = canvas.get_width_height()
        return width, height, bytes(canvas.buffer_rgba()), reuse
