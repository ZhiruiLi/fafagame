using Godot;

namespace Fafagame.View.UI;

public static class UiTheme
{
    public static readonly Color Paper = new("#FFF8EC");
    public static readonly Color PaperWarm = new("#F6E9D2");
    public static readonly Color PaperRecessed = new("#EDE0C8");
    public static readonly Color WoodDark = new("#4B362C");
    public static readonly Color WoodBorder = new("#C7AA84");
    public static readonly Color Terracotta = new("#D4845A");
    public static readonly Color TerracottaDeep = new("#B5653E");
    public static readonly Color Leaf = new("#6FA86A");
    public static readonly Color LeafBright = new("#86C278");
    public static readonly Color Amber = new("#E2A24B");
    public static readonly Color Berry = new("#DC6448");
    public static readonly Color Sea = new("#4C8DAB");
    public static readonly Color SeaDeep = new("#2E6C8A");
    public static readonly Color Gold = new("#E3A93B");
    public static readonly Color Ink = new("#3A2A28");
    public static readonly Color InkMuted = new("#7A6558");
    public static readonly Color CreamText = new("#FFF8EC");

    private static Font? _font;

    public static Font Font => _font ??= new SystemFont
    {
        FontNames = new[] { "Microsoft YaHei UI", "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC" },
    };

    public static StyleBoxFlat Card(Color? bg = null, Color? border = null, int borderWidth = 2, int radius = 16, int margin = 12, bool shadow = true)
    {
        var box = new StyleBoxFlat
        {
            BgColor = bg ?? new Color(Paper.R, Paper.G, Paper.B, 0.95f),
            BorderColor = border ?? WoodBorder,
            CornerRadiusTopLeft = radius,
            CornerRadiusTopRight = radius,
            CornerRadiusBottomLeft = radius,
            CornerRadiusBottomRight = radius,
        };
        box.SetBorderWidthAll(borderWidth);
        box.SetContentMarginAll(margin);
        if (shadow)
        {
            box.ShadowColor = new Color(0.14f, 0.09f, 0.06f, 0.22f);
            box.ShadowSize = 6;
            box.ShadowOffset = new Vector2(0, 3);
        }
        return box;
    }

    public static StyleBoxFlat Pill(Color bg, Color? border = null, int borderWidth = 0, int marginH = 12, int marginV = 6, int radius = 999)
    {
        var box = new StyleBoxFlat
        {
            BgColor = bg,
            BorderColor = border ?? Colors.Transparent,
            CornerRadiusTopLeft = radius,
            CornerRadiusTopRight = radius,
            CornerRadiusBottomLeft = radius,
            CornerRadiusBottomRight = radius,
            ContentMarginLeft = marginH,
            ContentMarginRight = marginH,
            ContentMarginTop = marginV,
            ContentMarginBottom = marginV,
        };
        if (borderWidth > 0) box.SetBorderWidthAll(borderWidth);
        return box;
    }

    public static StyleBoxFlat KeycapStyle(bool dark = true) => new()
    {
        BgColor = dark ? WoodDark : PaperWarm,
        BorderColor = dark ? new Color("#705446") : WoodBorder,
        BorderWidthTop = 1,
        BorderWidthLeft = 1,
        BorderWidthRight = 1,
        BorderWidthBottom = 3,
        CornerRadiusTopLeft = 6,
        CornerRadiusTopRight = 6,
        CornerRadiusBottomLeft = 6,
        CornerRadiusBottomRight = 6,
        ContentMarginLeft = 7,
        ContentMarginRight = 7,
        ContentMarginTop = 2,
        ContentMarginBottom = 2,
    };

    public static Label MakeLabel(string text, int size = 16, Color? color = null, HorizontalAlignment align = HorizontalAlignment.Left)
    {
        var label = new Label
        {
            Text = text,
            HorizontalAlignment = align,
            VerticalAlignment = VerticalAlignment.Center,
            MouseFilter = Control.MouseFilterEnum.Ignore,
        };
        StyleLabel(label, size, color);
        return label;
    }

    public static void StyleLabel(Label label, int size = 16, Color? color = null)
    {
        label.AddThemeFontOverride("font", Font);
        label.AddThemeFontSizeOverride("font_size", size);
        label.AddThemeColorOverride("font_color", color ?? Ink);
    }

    public static PanelContainer MakeKeycap(string keyText, bool dark = true, int fontSize = 13)
    {
        var wrap = new PanelContainer { MouseFilter = Control.MouseFilterEnum.Ignore };
        wrap.AddThemeStyleboxOverride("panel", KeycapStyle(dark));
        var label = MakeLabel(keyText, fontSize, dark ? CreamText : Ink, HorizontalAlignment.Center);
        wrap.AddChild(label);
        return wrap;
    }

    public static Button MakeButton(string text, bool primary = false, int fontSize = 16)
    {
        var btn = new Button
        {
            Text = text,
            FocusMode = Control.FocusModeEnum.None,
            MouseDefaultCursorShape = Control.CursorShape.PointingHand,
        };
        ApplyButtonTheme(btn, primary, fontSize);
        return btn;
    }

    public static void ApplyButtonTheme(Button btn, bool primary = false, int fontSize = 16)
    {
        btn.AddThemeFontOverride("font", Font);
        btn.AddThemeFontSizeOverride("font_size", fontSize);
        var fg = primary ? CreamText : Ink;
        btn.AddThemeColorOverride("font_color", fg);
        btn.AddThemeColorOverride("font_hover_color", fg);
        btn.AddThemeColorOverride("font_pressed_color", fg);
        btn.AddThemeColorOverride("font_disabled_color", new Color("#A69686"));

        var normalBg = primary ? Terracotta : Paper;
        var hoverBg = primary ? new Color("#DF9268") : PaperWarm;
        var pressBg = primary ? TerracottaDeep : new Color("#E5D3B5");
        var borderCol = primary ? TerracottaDeep : WoodBorder;

        btn.AddThemeStyleboxOverride("normal", ButtonBox(normalBg, borderCol, bottomLip: 3));
        btn.AddThemeStyleboxOverride("hover", ButtonBox(hoverBg, primary ? Ink : Terracotta, bottomLip: 3));
        btn.AddThemeStyleboxOverride("pressed", ButtonBox(pressBg, borderCol, bottomLip: 1));
        btn.AddThemeStyleboxOverride("disabled", ButtonBox(new Color("#EDE5D8"), new Color("#D8CCB9"), bottomLip: 1));
    }

    private static StyleBoxFlat ButtonBox(Color bg, Color border, int bottomLip) => new()
    {
        BgColor = bg,
        BorderColor = border,
        BorderWidthTop = 2,
        BorderWidthLeft = 2,
        BorderWidthRight = 2,
        BorderWidthBottom = 2 + bottomLip,
        CornerRadiusTopLeft = 11,
        CornerRadiusTopRight = 11,
        CornerRadiusBottomLeft = 11,
        CornerRadiusBottomRight = 11,
        ContentMarginLeft = 12,
        ContentMarginRight = 12,
        ContentMarginTop = 6,
        ContentMarginBottom = 6,
    };
}
