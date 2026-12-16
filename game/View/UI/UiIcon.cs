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
        TextureFilter = TextureFilterEnum.LinearWithMipmaps;
        CustomMinimumSize = new Vector2(size, size);
        MouseFilter = MouseFilterEnum.Ignore;
    }

    private static readonly Dictionary<IconKind, Texture2D> Textures = new();

    private static Texture2D Texture(IconKind kind)
    {
        if (Textures.TryGetValue(kind, out var texture)) return texture;
        var path = kind switch
        {
            IconKind.Hoe => "Items/icon_item_hoe",
            IconKind.Can => "Items/icon_item_watering_can",
            IconKind.Rod => "Items/icon_item_fishing_rod",
            IconKind.Seed => "Items/icon_item_taro_seed",
            IconKind.Fruit => "Items/icon_item_fruit",
            IconKind.Fish => "Items/icon_item_fish",
            IconKind.Taro => "Items/icon_item_taro",
            IconKind.Bag => "Items/icon_item_satchel",
            IconKind.Hand => "UI/icon_ui_empty_hand",
            IconKind.Lock => "UI/icon_ui_lock",
            IconKind.Coin => "UI/icon_ui_coin",
            IconKind.Stamina => "UI/icon_ui_stamina",
            IconKind.Sun => "UI/icon_ui_sun",
            IconKind.Moon => "UI/icon_ui_moon",
            IconKind.Merchant => "UI/icon_ui_merchant",
            IconKind.Tent => "UI/icon_ui_tent",
            _ => "UI/icon_ui_alert",
        };
        return Textures[kind] = GD.Load<Texture2D>($"res://Assets/Icons/{path}.png");
    }

    public override void _Draw()
    {
        var side = Mathf.Min(Size.X, Size.Y);
        if (side <= 0f) return;
        var size = Vector2.One * side;
        DrawTextureRect(Texture(_kind), new Rect2((Size - size) * 0.5f, size), false);
    }
}
