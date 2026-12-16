using Godot;

namespace Fafagame.View.UI;

public enum IconKind
{
    Hoe,
    Can,
    Rod,
    Hand,
    Seed,
    Fruit,
    Fish,
    Taro,
    Bag,
    Sword,
    Lock,
    Coin,
    Stamina,
    Sun,
    Moon,
    Merchant,
    Tent,
    Alert,
}

public static class ItemIcons
{
    private static readonly Dictionary<string, IconKind> Map = new(StringComparer.OrdinalIgnoreCase)
    {
        ["hoe"] = IconKind.Hoe,
        ["can"] = IconKind.Can,
        ["rod"] = IconKind.Rod,
        ["hand"] = IconKind.Hand,
        ["seed"] = IconKind.Seed,
        ["fruit"] = IconKind.Fruit,
        ["fish"] = IconKind.Fish,
        ["taro"] = IconKind.Taro,
        ["bag"] = IconKind.Bag,
        ["sword"] = IconKind.Sword,
        ["lock"] = IconKind.Lock,
        ["coin"] = IconKind.Coin,
    };

    public static IconKind Resolve(string icon) =>
        Map.TryGetValue(icon ?? "", out var kind) ? kind : IconKind.Alert;
}

public partial class UiIcon : Control
{
    private IconKind _kind;

    public IconKind Kind
    {
        get => _kind;
        set
        {
            if (_kind == value) return;
            _kind = value;
            QueueRedraw();
        }
    }

    public UiIcon() : this(IconKind.Seed, 24) { }

    public UiIcon(IconKind kind, float size = 24f)
    {
        _kind = kind;
        CustomMinimumSize = new Vector2(size, size);
        MouseFilter = MouseFilterEnum.Ignore;
    }

    public override void _Draw()
    {
        var s = Mathf.Min(Size.X, Size.Y);
        if (s <= 2f) return;
        var c = Size * 0.5f;
        var r = s * 0.42f;

        switch (_kind)
        {
            case IconKind.Hoe:
                DrawLine(c + new Vector2(-r * 0.65f, r * 0.7f), c + new Vector2(r * 0.35f, -r * 0.45f), new Color("#8A5A3A"), s * 0.14f, true);
                DrawPolygon(
                    new[]
                    {
                        c + new Vector2(r * 0.12f, -r * 0.62f),
                        c + new Vector2(r * 0.82f, -r * 0.12f),
                        c + new Vector2(r * 0.58f, r * 0.16f),
                        c + new Vector2(-r * 0.04f, -r * 0.34f),
                    },
                    new[] { UiTheme.WoodDark });
                break;

            case IconKind.Can:
                DrawCircle(c + new Vector2(-r * 0.08f, r * 0.12f), r * 0.58f, UiTheme.Sea);
                DrawArc(c + new Vector2(-r * 0.08f, -r * 0.28f), r * 0.36f, Mathf.Pi, Mathf.Tau, 14, UiTheme.SeaDeep, s * 0.1f, true);
                DrawLine(c + new Vector2(r * 0.3f, r * 0.05f), c + new Vector2(r * 0.78f, -r * 0.35f), UiTheme.SeaDeep, s * 0.13f, true);
                DrawCircle(c + new Vector2(r * 0.82f, -r * 0.38f), r * 0.14f, new Color("#9ADAF0"));
                break;

            case IconKind.Rod:
                DrawLine(c + new Vector2(-r * 0.72f, r * 0.72f), c + new Vector2(r * 0.42f, -r * 0.72f), new Color("#8A5A3A"), s * 0.12f, true);
                DrawLine(c + new Vector2(r * 0.42f, -r * 0.72f), c + new Vector2(r * 0.55f, r * 0.25f), new Color("#C7B59B"), Mathf.Max(1.5f, s * 0.05f), true);
                DrawCircle(c + new Vector2(r * 0.55f, r * 0.38f), r * 0.24f, UiTheme.Berry);
                DrawCircle(c + new Vector2(r * 0.55f, r * 0.28f), r * 0.12f, Colors.White);
                break;

            case IconKind.Hand:
                DrawCircle(c + new Vector2(0, r * 0.18f), r * 0.48f, new Color("#EAA983"));
                for (var i = -1; i <= 1; i++)
                    DrawLine(c + new Vector2(i * r * 0.26f, r * 0.05f), c + new Vector2(i * r * 0.3f, -r * 0.55f), new Color("#EAA983"), s * 0.13f, true);
                DrawLine(c + new Vector2(-r * 0.35f, r * 0.2f), c + new Vector2(-r * 0.65f, -r * 0.08f), new Color("#EAA983"), s * 0.13f, true);
                break;

            case IconKind.Seed:
                DrawCircle(c + new Vector2(0, r * 0.16f), r * 0.55f, new Color("#C89B68"));
                DrawCircle(c + new Vector2(-r * 0.2f, -r * 0.32f), r * 0.28f, UiTheme.LeafBright);
                DrawCircle(c + new Vector2(r * 0.22f, -r * 0.28f), r * 0.24f, UiTheme.Leaf);
                break;

            case IconKind.Fruit:
                DrawCircle(c + new Vector2(0, r * 0.14f), r * 0.65f, UiTheme.Berry);
                DrawCircle(c + new Vector2(-r * 0.2f, -r * 0.02f), r * 0.18f, new Color("#F59C84"));
                DrawCircle(c + new Vector2(0, -r * 0.52f), r * 0.26f, UiTheme.Leaf);
                break;

            case IconKind.Fish:
                DrawPolygon(
                    new[]
                    {
                        c + new Vector2(r * 0.45f, 0),
                        c + new Vector2(r * 0.85f, -r * 0.42f),
                        c + new Vector2(r * 0.85f, r * 0.42f),
                    },
                    new[] { UiTheme.SeaDeep });
                DrawCircle(c + new Vector2(-r * 0.08f, 0), r * 0.56f, UiTheme.Sea);
                DrawCircle(c + new Vector2(-r * 0.32f, -r * 0.1f), r * 0.12f, Colors.White);
                DrawCircle(c + new Vector2(-r * 0.34f, -r * 0.1f), r * 0.06f, UiTheme.Ink);
                break;

            case IconKind.Taro:
                DrawCircle(c + new Vector2(0, r * 0.22f), r * 0.58f, UiTheme.Terracotta);
                DrawLine(c + new Vector2(-r * 0.35f, r * 0.2f), c + new Vector2(r * 0.35f, r * 0.2f), UiTheme.TerracottaDeep, s * 0.08f, true);
                DrawCircle(c + new Vector2(-r * 0.22f, -r * 0.42f), r * 0.3f, UiTheme.Leaf);
                DrawCircle(c + new Vector2(r * 0.22f, -r * 0.42f), r * 0.28f, UiTheme.LeafBright);
                break;

            case IconKind.Bag:
                DrawRect(new Rect2(c.X - r * 0.55f, c.Y - r * 0.15f, r * 1.1f, r * 0.85f), new Color("#8A5A3A"));
                DrawArc(c + new Vector2(0, -r * 0.15f), r * 0.42f, Mathf.Pi, Mathf.Tau, 16, UiTheme.Terracotta, s * 0.12f, true);
                DrawLine(c + new Vector2(-r * 0.22f, -r * 0.15f), c + new Vector2(r * 0.22f, -r * 0.15f), new Color("#F4E2C4"), s * 0.08f, true);
                break;

            case IconKind.Sword:
                DrawLine(c + new Vector2(-r * 0.55f, r * 0.55f), c + new Vector2(r * 0.65f, -r * 0.65f), new Color("#D4DCE2"), s * 0.14f, true);
                DrawLine(c + new Vector2(-r * 0.38f, r * 0.12f), c + new Vector2(-r * 0.12f, r * 0.38f), UiTheme.Gold, s * 0.12f, true);
                DrawLine(c + new Vector2(-r * 0.62f, r * 0.62f), c + new Vector2(-r * 0.36f, r * 0.36f), new Color("#8A5A3A"), s * 0.13f, true);
                break;

            case IconKind.Lock:
                DrawArc(c + new Vector2(0, -r * 0.22f), r * 0.34f, Mathf.Pi, Mathf.Tau, 14, UiTheme.InkMuted, s * 0.11f, true);
                DrawRect(new Rect2(c.X - r * 0.46f, c.Y - r * 0.12f, r * 0.92f, r * 0.68f), UiTheme.InkMuted);
                break;

            case IconKind.Coin:
                DrawCircle(c, r * 0.78f, UiTheme.Gold);
                DrawCircle(c, r * 0.54f, new Color("#F7CA65"));
                DrawArc(c, r * 0.56f, 0, Mathf.Tau, 20, new Color("#B97E1F"), Mathf.Max(1.5f, s * 0.07f), true);
                break;

            case IconKind.Stamina:
                DrawCircle(c + new Vector2(-r * 0.06f, r * 0.08f), r * 0.62f, UiTheme.Leaf);
                DrawCircle(c + new Vector2(r * 0.14f, -r * 0.16f), r * 0.44f, UiTheme.LeafBright);
                DrawLine(c + new Vector2(-r * 0.35f, r * 0.48f), c + new Vector2(r * 0.28f, -r * 0.28f), new Color("#436B40"), s * 0.09f, true);
                break;

            case IconKind.Sun:
                DrawCircle(c, r * 0.56f, UiTheme.Gold);
                for (var i = 0; i < 8; i++)
                {
                    var a = i * Mathf.Tau / 8f;
                    var dir = new Vector2(Mathf.Cos(a), Mathf.Sin(a));
                    DrawLine(c + dir * (r * 0.72f), c + dir * (r * 0.96f), UiTheme.Amber, Mathf.Max(1.8f, s * 0.09f), true);
                }
                break;

            case IconKind.Moon:
                DrawCircle(c, r * 0.68f, new Color("#F2C96B"));
                DrawCircle(c + new Vector2(r * 0.28f, -r * 0.18f), r * 0.56f, UiTheme.WoodDark);
                break;

            case IconKind.Merchant:
                DrawCircle(c + new Vector2(0, r * 0.18f), r * 0.58f, new Color("#F2D2B6"));
                DrawPolygon(
                    new[]
                    {
                        c + new Vector2(-r * 0.68f, -r * 0.12f),
                        c + new Vector2(r * 0.68f, -r * 0.12f),
                        c + new Vector2(r * 0.48f, -r * 0.68f),
                        c + new Vector2(-r * 0.48f, -r * 0.68f),
                    },
                    new[] { UiTheme.SeaDeep });
                DrawCircle(c + new Vector2(-r * 0.2f, r * 0.2f), r * 0.09f, UiTheme.Ink);
                DrawCircle(c + new Vector2(r * 0.2f, r * 0.2f), r * 0.09f, UiTheme.Ink);
                break;

            case IconKind.Tent:
                DrawPolygon(
                    new[]
                    {
                        c + new Vector2(0, -r * 0.75f),
                        c + new Vector2(r * 0.82f, r * 0.7f),
                        c + new Vector2(-r * 0.82f, r * 0.7f),
                    },
                    new[] { new Color("#F4E2C4") });
                DrawPolygon(
                    new[]
                    {
                        c + new Vector2(0, r * 0.05f),
                        c + new Vector2(r * 0.34f, r * 0.7f),
                        c + new Vector2(-r * 0.34f, r * 0.7f),
                    },
                    new[] { UiTheme.Terracotta });
                break;

            case IconKind.Alert:
                DrawCircle(c, r * 0.82f, UiTheme.Berry);
                DrawLine(c + new Vector2(0, -r * 0.42f), c + new Vector2(0, r * 0.1f), Colors.White, s * 0.18f, true);
                DrawCircle(c + new Vector2(0, r * 0.42f), r * 0.11f, Colors.White);
                break;
        }
    }
}
