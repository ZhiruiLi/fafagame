using Fafagame.Sim;
using Godot;

namespace Fafagame.View;

public partial class GameHud : CanvasLayer
{
    public bool Blocking => _dialogue.Visible || _shop.Visible || _bag.Visible;
    public event Action? ContinuePressed;
    public event Action? BuyPressed;
    public event Action<ItemId, int>? SellPressed;
    public event Action<ItemId>? EatPressed;
    public event Action<int>? ToolPressed;

    private readonly Label _day = new();
    private readonly Label _clock = new();
    private readonly Label _gold = new();
    private readonly ColorRect _staminaFill = new();
    private readonly Label _toast = new();
    private readonly Label _fish = new();
    private readonly PanelContainer _dialogue = new();
    private readonly Label _line = new();
    private readonly PanelContainer _shop = new();
    private readonly VBoxContainer _shopRows = new();
    private readonly PanelContainer _bag = new();
    private readonly VBoxContainer _bagRows = new();
    private readonly Button[] _tools = new Button[4];
    private double _toastLeft;
    private Font? _font;

    public override void _Ready()
    {
        _font = new SystemFont { FontNames = new[] { "Microsoft YaHei", "PingFang SC", "Noto Sans CJK SC" } };
        var root = new Control { AnchorRight = 1, AnchorBottom = 1, MouseFilter = Control.MouseFilterEnum.Ignore };
        AddChild(root);

        var status = Panel(_font);
        status.Position = new Vector2(20, 18);
        status.CustomMinimumSize = new Vector2(240, 132);
        root.AddChild(status);
        var box = new VBoxContainer();
        status.AddChild(box);
        box.AddThemeConstantOverride("separation", 4);
        AddLabel(box, _day);
        AddLabel(box, _clock);
        AddLabel(box, _gold);
        var bar = new ColorRect { Color = new Color("#3A2A28"), CustomMinimumSize = new Vector2(200, 16) };
        box.AddChild(bar);
        _staminaFill.Color = Palette.Leaf;
        _staminaFill.Size = new Vector2(200, 16);
        bar.AddChild(_staminaFill);

        var toolRow = new HBoxContainer
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 1,
            AnchorBottom = 1,
            OffsetLeft = -220,
            OffsetRight = 220,
            OffsetTop = -84,
            OffsetBottom = -24,
            Alignment = BoxContainer.AlignmentMode.Center,
        };
        root.AddChild(toolRow);
        for (var i = 0; i < 4; i++)
        {
            var index = i;
            var button = new Button { CustomMinimumSize = new Vector2(96, 48) };
            button.AddThemeFontOverride("font", _font);
            button.AddThemeColorOverride("font_color", Palette.Ink);
            button.AddThemeColorOverride("font_hover_color", Palette.Ink);
            button.AddThemeStyleboxOverride("normal", PanelStyle(new Color("#FFF6E8")));
            button.AddThemeStyleboxOverride("hover", PanelStyle(Palette.Sand));
            button.AddThemeStyleboxOverride("pressed", PanelStyle(Palette.Clay));
            button.Pressed += () => ToolPressed?.Invoke(index);
            _tools[i] = button;
            toolRow.AddChild(button);
        }

        _toast.AnchorLeft = 0.5f;
        _toast.AnchorRight = 0.5f;
        _toast.OffsetLeft = -220;
        _toast.OffsetRight = 220;
        _toast.OffsetTop = 170;
        _toast.OffsetBottom = 210;
        _toast.HorizontalAlignment = HorizontalAlignment.Center;
        _toast.AddThemeFontOverride("font", _font);
        _toast.AddThemeFontSizeOverride("font_size", 22);
        _toast.AddThemeColorOverride("font_color", Palette.Ink);
        _toast.Visible = false;
        root.AddChild(_toast);

        _fish.AnchorLeft = 0.5f;
        _fish.AnchorRight = 0.5f;
        _fish.AnchorTop = 0.5f;
        _fish.AnchorBottom = 0.5f;
        _fish.OffsetLeft = -160;
        _fish.OffsetRight = 160;
        _fish.OffsetTop = -40;
        _fish.OffsetBottom = 20;
        _fish.HorizontalAlignment = HorizontalAlignment.Center;
        _fish.AddThemeFontOverride("font", _font);
        _fish.AddThemeFontSizeOverride("font_size", 36);
        _fish.AddThemeColorOverride("font_color", Colors.White);
        _fish.Visible = false;
        root.AddChild(_fish);

        BuildDialogue(root);
        BuildShop(root);
        BuildBag(root);
    }

    public void Refresh(SimWorld world, int tool)
    {
        var text = world.Text;
        _day.Text = string.Format(text.Day, world.Day);
        _clock.Text = string.Format(text.Time, world.Hour, world.Minute);
        _gold.Text = string.Format(text.Gold, world.Gold);
        _staminaFill.Size = new Vector2(200f * world.Stamina / 100f, 16);
        var names = new[] { text.Tools.Hoe, text.Tools.Can, text.Tools.Rod, text.Tools.Hand };
        for (var i = 0; i < 4; i++)
        {
            _tools[i].Text = $"{i + 1} {names[i]}";
            _tools[i].Modulate = i == tool ? Colors.White : new Color(1, 1, 1, 0.65f);
        }
    }

    public void ShowToast(string message)
    {
        if (message.Length == 0) return;
        _toast.Text = message;
        _toast.Visible = true;
        _toastLeft = 2.4;
    }

    public void FishHint(string? message)
    {
        _fish.Visible = message != null;
        _fish.Text = message ?? "";
    }

    public void ShowLines(IReadOnlyList<string> lines, int index, string continueLabel)
    {
        _line.Text = lines[index];
        _dialogue.Visible = true;
        _dialogue.GetNode<Button>("Continue").Text = continueLabel;
    }

    public void HideDialogue() => _dialogue.Visible = false;
    public void HideShop() => _shop.Visible = false;

    public void ShowShop(SimWorld world)
    {
        _shop.Visible = true;
        foreach (var child in _shopRows.GetChildren()) child.QueueFree();
        var text = world.Text;
        AddTrade(text.Items.TaroSeed, $"{text.BuySeed} {world.SeedPrice}", () => BuyPressed?.Invoke());
        AddSellRow(world, ItemId.Fruit, text.Items.Fruit);
        AddSellRow(world, ItemId.Fish, text.Items.Fish);
        AddSellRow(world, ItemId.Taro, text.Items.Taro);
        var close = new Button { Text = text.Close };
        close.AddThemeFontOverride("font", _font);
        close.Pressed += () => _shop.Visible = false;
        _shopRows.AddChild(close);
    }

    public void RefreshBag(SimWorld world)
    {
        if (!_bag.Visible) return;
        _bag.Visible = false;
        ToggleBag(world);
    }

    public void ToggleBag(SimWorld world)
    {
        _bag.Visible = !_bag.Visible;
        if (!_bag.Visible) return;
        foreach (var child in _bagRows.GetChildren()) child.QueueFree();
        AddFoodRow(world, ItemId.Fruit, world.Text.Items.Fruit);
        AddFoodRow(world, ItemId.Fish, world.Text.Items.Fish);
        AddFoodRow(world, ItemId.TaroSeed, world.Text.Items.TaroSeed);
        AddFoodRow(world, ItemId.Taro, world.Text.Items.Taro);
    }

    public override void _Process(double delta)
    {
        if (_toastLeft <= 0) return;
        _toastLeft -= delta;
        if (_toastLeft <= 0) _toast.Visible = false;
    }

    private void AddSellRow(SimWorld world, ItemId item, string name)
    {
        var count = world.Count(item);
        var row = new HBoxContainer();
        var label = new Label { Text = $"{name} x{count}  {world.SellPrice(item)}" };
        label.AddThemeFontOverride("font", _font);
        row.AddChild(label);
        var one = new Button { Text = world.Text.SellOne };
        var all = new Button { Text = world.Text.SellAll };
        one.AddThemeFontOverride("font", _font);
        all.AddThemeFontOverride("font", _font);
        one.Pressed += () => SellPressed?.Invoke(item, 1);
        all.Pressed += () => SellPressed?.Invoke(item, Math.Max(1, count));
        row.AddChild(one);
        row.AddChild(all);
        _shopRows.AddChild(row);
    }

    private void AddFoodRow(SimWorld world, ItemId item, string name)
    {
        var row = new HBoxContainer();
        var label = new Label { Text = $"{name} x{world.Count(item)}" };
        label.AddThemeFontOverride("font", _font);
        row.AddChild(label);
        if (item is ItemId.Fruit or ItemId.Fish)
        {
            var eat = new Button { Text = world.Text.Eat };
            eat.AddThemeFontOverride("font", _font);
            eat.Pressed += () => EatPressed?.Invoke(item);
            row.AddChild(eat);
        }
        _bagRows.AddChild(row);
    }

    private void AddTrade(string labelText, string buttonText, Action action)
    {
        var row = new HBoxContainer();
        var label = new Label { Text = labelText };
        label.AddThemeFontOverride("font", _font);
        var button = new Button { Text = buttonText };
        button.AddThemeFontOverride("font", _font);
        button.Pressed += action;
        row.AddChild(label);
        row.AddChild(button);
        _shopRows.AddChild(row);
    }

    private void BuildDialogue(Control root)
    {
        _dialogue.Visible = false;
        _dialogue.AnchorLeft = 0.5f;
        _dialogue.AnchorRight = 0.5f;
        _dialogue.AnchorTop = 1;
        _dialogue.AnchorBottom = 1;
        _dialogue.OffsetLeft = -320;
        _dialogue.OffsetRight = 320;
        _dialogue.OffsetTop = -220;
        _dialogue.OffsetBottom = -110;
        _dialogue.AddThemeStyleboxOverride("panel", PanelStyle(new Color("#FFF6E8")));
        var box = new VBoxContainer();
        _dialogue.AddChild(box);
        _line.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _line.CustomMinimumSize = new Vector2(600, 48);
        _line.AddThemeFontOverride("font", _font);
        _line.AddThemeFontSizeOverride("font_size", 22);
        _line.AddThemeColorOverride("font_color", Palette.Ink);
        box.AddChild(_line);
        var button = new Button { Name = "Continue" };
        button.AddThemeFontOverride("font", _font);
        button.Pressed += () => ContinuePressed?.Invoke();
        box.AddChild(button);
        root.AddChild(_dialogue);
    }

    private void BuildShop(Control root)
    {
        _shop.Visible = false;
        _shop.AnchorLeft = 1;
        _shop.AnchorRight = 1;
        _shop.AnchorTop = 0.5f;
        _shop.AnchorBottom = 0.5f;
        _shop.OffsetLeft = -360;
        _shop.OffsetRight = -24;
        _shop.OffsetTop = -180;
        _shop.OffsetBottom = 180;
        _shop.AddThemeStyleboxOverride("panel", PanelStyle(new Color("#FFF6E8")));
        _shop.AddChild(_shopRows);
        root.AddChild(_shop);
    }

    private void BuildBag(Control root)
    {
        _bag.Visible = false;
        _bag.AnchorLeft = 0;
        _bag.AnchorTop = 0.5f;
        _bag.AnchorBottom = 0.5f;
        _bag.OffsetLeft = 20;
        _bag.OffsetTop = -120;
        _bag.OffsetRight = 280;
        _bag.OffsetBottom = 120;
        _bag.AddThemeStyleboxOverride("panel", PanelStyle(new Color("#FFF6E8")));
        _bag.AddChild(_bagRows);
        root.AddChild(_bag);
    }

    private static PanelContainer Panel(Font font)
    {
        var panel = new PanelContainer();
        panel.AddThemeStyleboxOverride("panel", PanelStyle(new Color("#FFF6E8", 0.92f)));
        return panel;
    }

    private static StyleBoxFlat PanelStyle(Color color)
    {
        var box = new StyleBoxFlat
        {
            BgColor = color,
            CornerRadiusTopLeft = 18,
            CornerRadiusTopRight = 18,
            CornerRadiusBottomLeft = 18,
            CornerRadiusBottomRight = 18,
        };
        box.SetContentMarginAll(12);
        return box;
    }

    private void AddLabel(VBoxContainer box, Label label)
    {
        label.AddThemeFontOverride("font", _font);
        label.AddThemeFontSizeOverride("font_size", 20);
        label.AddThemeColorOverride("font_color", Palette.Ink);
        box.AddChild(label);
    }
}
