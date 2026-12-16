using Fafagame.Sim;
using Godot;

namespace Fafagame.View.UI;

public partial class ItemTooltipOverlay : Control
{
    private readonly PanelContainer _card;
    private readonly Label _title;
    private readonly PanelContainer _countPill;
    private readonly Label _countLabel;
    private readonly Label _body;
    private readonly Label _hint;

    private readonly Control _cursorWrap;
    private readonly UiIcon _cursorIcon;
    private readonly Label _cursorCount;

    private object? _ownerToken;

    public ItemTooltipOverlay()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        MouseFilter = MouseFilterEnum.Ignore;

        _card = new PanelContainer { Visible = false, MouseFilter = MouseFilterEnum.Ignore };
        _card.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(1f, 0.98f, 0.93f, 0.97f), new Color("#6D4F3E"), 2, 10, 10, shadow: true));
        AddChild(_card);

        var col = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        col.AddThemeConstantOverride("separation", 4);
        _card.AddChild(col);

        var head = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        head.AddThemeConstantOverride("separation", 8);
        _title = UiTheme.MakeLabel("", 16, UiTheme.Ink);
        head.AddChild(_title);

        _countPill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore, SizeFlagsVertical = SizeFlags.ShrinkCenter };
        _countPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.PaperRecessed, null, 0, 7, 1, radius: 8));
        _countLabel = UiTheme.MakeLabel("", 12, UiTheme.InkMuted);
        _countPill.AddChild(_countLabel);
        head.AddChild(_countPill);
        col.AddChild(head);

        _body = UiTheme.MakeLabel("", 13, UiTheme.InkMuted);
        _body.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _body.CustomMinimumSize = new Vector2(180f, 0f);
        col.AddChild(_body);

        _hint = UiTheme.MakeLabel("", 12, UiTheme.TerracottaDeep);
        col.AddChild(_hint);

        _cursorWrap = new Control
        {
            Visible = false,
            CustomMinimumSize = new Vector2(46f, 46f),
            Size = new Vector2(46f, 46f),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        AddChild(_cursorWrap);

        _cursorIcon = new UiIcon(IconKind.Hand, 40f)
        {
            Size = new Vector2(40f, 40f),
            Position = new Vector2(3f, 3f),
        };
        _cursorWrap.AddChild(_cursorIcon);

        _cursorCount = new Label
        {
            AnchorLeft = 1f,
            AnchorRight = 1f,
            AnchorTop = 1f,
            AnchorBottom = 1f,
            OffsetLeft = -36f,
            OffsetRight = 0f,
            OffsetTop = -20f,
            OffsetBottom = 0f,
            HorizontalAlignment = HorizontalAlignment.Right,
            VerticalAlignment = VerticalAlignment.Bottom,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _cursorCount.AddThemeFontOverride("font", UiTheme.Font);
        _cursorCount.AddThemeFontSizeOverride("font_size", 14);
        _cursorCount.AddThemeColorOverride("font_color", UiTheme.CreamText);
        _cursorCount.AddThemeColorOverride("font_outline_color", UiTheme.Ink);
        _cursorCount.AddThemeConstantOverride("outline_size", 4);
        _cursorWrap.AddChild(_cursorCount);
    }

    public override void _Process(double delta)
    {
        var mouse = GetViewport().GetMousePosition();
        if (_cursorWrap.Visible)
            _cursorWrap.Position = mouse - new Vector2(22f, 22f);

        if (_card.Visible)
        {
            var vp = GetViewportRect().Size;
            var size = _card.GetCombinedMinimumSize();
            _card.Size = size;
            var x = mouse.X + 16f;
            if (x + size.X + 10f > vp.X)
                x = Math.Max(10f, mouse.X - size.X - 14f);
            var y = mouse.Y - size.Y - 12f;
            if (y < 10f)
                y = Math.Min(vp.Y - size.Y - 10f, mouse.Y + 20f);
            _card.Position = new Vector2(x, y);
        }
        _ = delta;
    }

    public void ShowItem(object ownerToken, SimWorld world, ItemDef def, int count, string? actionHint = null)
    {
        _ownerToken = ownerToken;
        _title.Text = def.Name;
        if (count > 1)
        {
            _countLabel.Text = $"×{count}";
            _countPill.Visible = true;
        }
        else
        {
            _countPill.Visible = false;
        }

        var lines = DescribeBehaviors(world, def);
        _body.Text = string.Join("\n", lines);
        _body.Visible = lines.Count > 0;

        var hint = actionHint ?? DefaultActionHint(world, def);
        _hint.Text = hint;
        _hint.Visible = !string.IsNullOrEmpty(hint);
        _card.Visible = true;
    }

    public void ShowText(object ownerToken, string title, string body = "", string hint = "")
    {
        _ownerToken = ownerToken;
        _title.Text = title;
        _countPill.Visible = false;
        _body.Text = body;
        _body.Visible = !string.IsNullOrEmpty(body);
        _hint.Text = hint;
        _hint.Visible = !string.IsNullOrEmpty(hint);
        _card.Visible = true;
    }

    public void ClearIfOwner(object ownerToken)
    {
        if (!ReferenceEquals(_ownerToken, ownerToken)) return;
        HideTooltip();
    }

    public void HideTooltip()
    {
        _ownerToken = null;
        _card.Visible = false;
    }

    public void SetCursorStack(ItemDef? def, int count)
    {
        if (def == null || count <= 0)
        {
            _cursorWrap.Visible = false;
            return;
        }

        _cursorIcon.Kind = ItemIcons.Resolve(def.Icon);
        _cursorCount.Text = count > 1 ? count.ToString() : "";
        _cursorWrap.Visible = true;
    }

    public static List<string> DescribeBehaviors(SimWorld world, ItemDef def)
    {
        var p = world.Text.Prompts;
        var lines = new List<string>();
        if (def.TryGet<ToolBehavior>(out _))
            lines.Add(p.BehaviorTool);
        if (def.TryGet<SeedBehavior>(out var seed) && world.Catalog.FindCrop(seed.Crop) is { } crop)
            lines.Add(string.Format(p.BehaviorSeed, crop.GrowthDays));
        if (def.TryGet<FoodBehavior>(out var food))
            lines.Add(string.Format(p.BehaviorFood, food.Heal));
        if (def.TryGet<WeaponBehavior>(out var weapon))
            lines.Add(string.Format(p.BehaviorWeapon, weapon.Damage));
        if (def.TryGet<BackpackBehavior>(out var pack))
            lines.Add(string.Format(p.BehaviorPack, pack.Slots));
        if (def.TryGet<SellableBehavior>(out var sell))
            lines.Add(string.Format(p.BehaviorSell, sell.Price));
        return lines;
    }

    private static string DefaultActionHint(SimWorld world, ItemDef def)
    {
        var p = world.Text.Prompts;
        if (def.TryGet<FoodBehavior>(out _)) return p.HintEat;
        if (def.TryGet<BackpackBehavior>(out _)) return p.HintEquip;
        if (def.TryGet<SeedBehavior>(out _)) return p.HintPlant;
        if (def.TryGet<ToolBehavior>(out _)) return p.HintTool;
        return "";
    }
}
