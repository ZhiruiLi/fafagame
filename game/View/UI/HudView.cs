using Fafagame.Sim;
using Godot;

namespace Fafagame.View.UI;

public partial class HudView : Control
{
    public event Action<int>? ToolSelected;
    public event Action? BagRequested;

    private UiIcon _skyIcon = null!;
    private Label _dayLabel = null!;
    private Label _timeLabel = null!;
    private Label _goldLabel = null!;
    private ColorRect _staminaFill = null!;
    private Label _staminaText = null!;
    private Label _guideTitle = null!;
    private Label _guideBody = null!;
    private readonly Label[] _itemCounts = new Label[4];
    private Button _bagBtn = null!;
    private readonly ToolSlot[] _slots = new ToolSlot[4];
    private PanelContainer _toolDock = null!;
    private PanelContainer _fishBanner = null!;
    private Label _fishLabel = null!;
    private PanelContainer _fishKey = null!;
    private float _displayStaminaRatio = 1f;
    private const float StaminaTrackWidth = 228f;

    public override void _Ready()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        MouseFilter = MouseFilterEnum.Ignore;

        BuildTopLeftStatus();
        BuildTopRightGuideAndPouch();
        BuildBottomToolDock();
        BuildFishBanner();
    }

    public void Refresh(SimWorld world, int selectedTool, string guideText, bool dimmedByOverlay, bool hideToolDock)
    {
        Modulate = dimmedByOverlay ? new Color(1, 1, 1, 0.55f) : Colors.White;
        _toolDock.Visible = !hideToolDock;

        var t = world.Text;
        _skyIcon.Kind = world.Hour >= 18 ? IconKind.Moon : IconKind.Sun;
        _dayLabel.Text = string.Format(t.Day, world.Day);
        _timeLabel.Text = string.Format(t.Time, world.Hour, world.Minute);
        _goldLabel.Text = string.Format(t.Gold, world.Gold);

        var targetRatio = Mathf.Clamp((float)world.Stamina / Math.Max(1, world.StaminaMax), 0f, 1f);
        _displayStaminaRatio = Mathf.Lerp(_displayStaminaRatio, targetRatio, 0.28f);
        _staminaFill.Size = new Vector2(StaminaTrackWidth * _displayStaminaRatio, 18);
        _staminaFill.Color = world.Stamina <= 20
            ? UiTheme.Berry
            : world.Stamina <= 45
                ? UiTheme.Amber
                : UiTheme.Leaf;
        _staminaText.Text = string.Format(t.Prompts.StaminaBar, world.Stamina, world.StaminaMax);

        _guideTitle.Text = t.Prompts.GuideHeader;
        _guideBody.Text = guideText;
        _bagBtn.Text = $"[I] {t.Prompts.BagButton}";

        ItemId[] order = { ItemId.TaroSeed, ItemId.Fruit, ItemId.Fish, ItemId.Taro };
        for (var i = 0; i < 4; i++)
            _itemCounts[i].Text = world.Count(order[i]).ToString();

        string[] toolNames = { t.Tools.Hoe, t.Tools.Can, t.Tools.Rod, t.Tools.Hand };
        for (var i = 0; i < 4; i++)
            _slots[i].SetState(toolNames[i], i == selectedTool);
    }

    public void SetFishBanner(string? message, bool urgent, string keyText)
    {
        if (string.IsNullOrEmpty(message))
        {
            _fishBanner.Visible = false;
            return;
        }
        _fishBanner.Visible = true;
        _fishLabel.Text = message;
        _fishKey.Visible = urgent;
        _fishKey.GetChild<Label>(0).Text = keyText;
        var bg = urgent ? new Color(0.86f, 0.36f, 0.25f, 0.96f) : new Color(0.18f, 0.42f, 0.54f, 0.93f);
        _fishBanner.AddThemeStyleboxOverride("panel", UiTheme.Pill(bg, Colors.White, 2, 18, 10));
    }

    private void BuildTopLeftStatus()
    {
        var card = new PanelContainer
        {
            Position = new Vector2(18, 16),
            CustomMinimumSize = new Vector2(276, 98),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        card.AddThemeStyleboxOverride("panel", UiTheme.Card(margin: 12));
        AddChild(card);

        var col = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        col.AddThemeConstantOverride("separation", 8);
        card.AddChild(col);

        var row1 = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row1.AddThemeConstantOverride("separation", 8);
        col.AddChild(row1);

        _skyIcon = new UiIcon(IconKind.Sun, 22);
        row1.AddChild(_skyIcon);
        _dayLabel = UiTheme.MakeLabel("", 18, UiTheme.Ink);
        row1.AddChild(_dayLabel);

        var clockPill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        clockPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.PaperRecessed, null, 0, 8, 2));
        _timeLabel = UiTheme.MakeLabel("", 15, UiTheme.InkMuted, HorizontalAlignment.Center);
        clockPill.AddChild(_timeLabel);
        row1.AddChild(clockPill);

        var spacer = new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        row1.AddChild(spacer);

        var goldPill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        goldPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(new Color("#FFF1CF"), new Color("#E0B861"), 1, 9, 2));
        var goldRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        goldRow.AddThemeConstantOverride("separation", 4);
        goldRow.AddChild(new UiIcon(IconKind.Coin, 18));
        _goldLabel = UiTheme.MakeLabel("", 16, UiTheme.Ink);
        goldRow.AddChild(_goldLabel);
        goldPill.AddChild(goldRow);
        row1.AddChild(goldPill);

        var row2 = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row2.AddThemeConstantOverride("separation", 8);
        col.AddChild(row2);

        row2.AddChild(new UiIcon(IconKind.Stamina, 20));
        var trackWrap = new PanelContainer
        {
            CustomMinimumSize = new Vector2(StaminaTrackWidth + 6f, 24f),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        trackWrap.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.WoodDark, new Color("#6E5244"), 1, 3, 3, radius: 9));
        var trackArea = new Control { CustomMinimumSize = new Vector2(StaminaTrackWidth, 18f), MouseFilter = MouseFilterEnum.Ignore };
        _staminaFill = new ColorRect
        {
            Color = UiTheme.Leaf,
            Size = new Vector2(StaminaTrackWidth, 18f),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        trackArea.AddChild(_staminaFill);
        _staminaText = UiTheme.MakeLabel("", 13, Colors.White, HorizontalAlignment.Center);
        _staminaText.Size = new Vector2(StaminaTrackWidth, 18f);
        trackArea.AddChild(_staminaText);
        trackWrap.AddChild(trackArea);
        row2.AddChild(trackWrap);
    }

    private void BuildTopRightGuideAndPouch()
    {
        var wrap = new VBoxContainer
        {
            AnchorLeft = 1,
            AnchorRight = 1,
            OffsetLeft = -386,
            OffsetRight = -18,
            OffsetTop = 16,
            OffsetBottom = 152,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        wrap.AddThemeConstantOverride("separation", 8);
        AddChild(wrap);

        var guideCard = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        guideCard.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(1f, 0.97f, 0.91f, 0.94f), UiTheme.WoodBorder, 2, 14, 10));
        var guideRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        guideRow.AddThemeConstantOverride("separation", 8);
        guideCard.AddChild(guideRow);

        var tag = new PanelContainer
        {
            SizeFlagsVertical = SizeFlags.ShrinkCenter,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        tag.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.Terracotta, null, 0, 8, 3, radius: 8));
        _guideTitle = UiTheme.MakeLabel("", 13, UiTheme.CreamText, HorizontalAlignment.Center);
        tag.AddChild(_guideTitle);
        guideRow.AddChild(tag);

        _guideBody = UiTheme.MakeLabel("", 14, UiTheme.Ink);
        _guideBody.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _guideBody.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        guideRow.AddChild(_guideBody);
        wrap.AddChild(guideCard);

        var pouchCard = new PanelContainer { SizeFlagsHorizontal = SizeFlags.ShrinkEnd };
        pouchCard.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(1f, 0.97f, 0.91f, 0.94f), UiTheme.WoodBorder, 2, 14, 7));
        var pouchRow = new HBoxContainer();
        pouchRow.AddThemeConstantOverride("separation", 8);
        pouchCard.AddChild(pouchRow);

        IconKind[] icons = { IconKind.Seed, IconKind.Fruit, IconKind.Fish, IconKind.Taro };
        for (var i = 0; i < 4; i++)
        {
            var chip = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
            chip.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.PaperRecessed, null, 0, 8, 3, radius: 9));
            var chipRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
            chipRow.AddThemeConstantOverride("separation", 4);
            chipRow.AddChild(new UiIcon(icons[i], 18));
            _itemCounts[i] = UiTheme.MakeLabel("0", 15, UiTheme.Ink);
            chipRow.AddChild(_itemCounts[i]);
            chip.AddChild(chipRow);
            pouchRow.AddChild(chip);
        }

        _bagBtn = UiTheme.MakeButton("", primary: false, fontSize: 14);
        _bagBtn.Pressed += () => BagRequested?.Invoke();
        pouchRow.AddChild(_bagBtn);
        wrap.AddChild(pouchCard);
    }

    private void BuildBottomToolDock()
    {
        _toolDock = new PanelContainer
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 1,
            AnchorBottom = 1,
            OffsetLeft = -214,
            OffsetRight = 214,
            OffsetTop = -88,
            OffsetBottom = -14,
        };
        _toolDock.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(0.29f, 0.21f, 0.17f, 0.90f), new Color("#7A5C49"), 2, 18, 8));
        AddChild(_toolDock);

        var row = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 8);
        _toolDock.AddChild(row);

        IconKind[] icons = { IconKind.Hoe, IconKind.Can, IconKind.Rod, IconKind.Hand };
        for (var i = 0; i < 4; i++)
        {
            var index = i;
            var slot = new ToolSlot(i + 1, icons[i], () => ToolSelected?.Invoke(index));
            _slots[i] = slot;
            row.AddChild(slot.Root);
        }
    }

    private void BuildFishBanner()
    {
        _fishBanner = new PanelContainer
        {
            Visible = false,
            MouseFilter = MouseFilterEnum.Ignore,
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 0.5f,
            AnchorBottom = 0.5f,
            OffsetLeft = -190,
            OffsetRight = 190,
            OffsetTop = -152,
            OffsetBottom = -98,
        };
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 8);
        row.AddChild(new UiIcon(IconKind.Fish, 22));
        _fishKey = UiTheme.MakeKeycap("", dark: false, fontSize: 13);
        row.AddChild(_fishKey);
        _fishLabel = UiTheme.MakeLabel("", 20, Colors.White, HorizontalAlignment.Center);
        row.AddChild(_fishLabel);
        _fishBanner.AddChild(row);
        AddChild(_fishBanner);
    }

    private sealed class ToolSlot
    {
        public Button Root { get; }
        private readonly Label _name;
        private readonly StyleBoxFlat _selectedBox;
        private readonly StyleBoxFlat _idleBox;
        private readonly StyleBoxFlat _hoverBox;

        public ToolSlot(int number, IconKind icon, Action onClick)
        {
            _selectedBox = UiTheme.Card(UiTheme.Paper, UiTheme.Terracotta, 3, 13, 6, shadow: false);
            _idleBox = UiTheme.Card(new Color(0.95f, 0.90f, 0.81f, 0.92f), new Color("#B89F7D"), 1, 13, 6, shadow: false);
            _hoverBox = UiTheme.Card(UiTheme.PaperWarm, UiTheme.Terracotta, 2, 13, 6, shadow: false);

            Root = new Button
            {
                CustomMinimumSize = new Vector2(94, 58),
                FocusMode = FocusModeEnum.None,
                MouseDefaultCursorShape = CursorShape.PointingHand,
            };
            Root.Pressed += onClick;

            var inner = new Control { AnchorRight = 1, AnchorBottom = 1, MouseFilter = MouseFilterEnum.Ignore };
            Root.AddChild(inner);

            var badge = new Label
            {
                Text = number.ToString(),
                Position = new Vector2(7, 3),
                MouseFilter = MouseFilterEnum.Ignore,
            };
            UiTheme.StyleLabel(badge, 12, UiTheme.InkMuted);
            inner.AddChild(badge);

            var iconNode = new UiIcon(icon, 26)
            {
                AnchorLeft = 0.5f,
                AnchorRight = 0.5f,
                OffsetLeft = -13,
                OffsetRight = 13,
                OffsetTop = 5,
                OffsetBottom = 31,
            };
            inner.AddChild(iconNode);

            _name = new Label
            {
                AnchorLeft = 0,
                AnchorRight = 1,
                AnchorTop = 1,
                AnchorBottom = 1,
                OffsetTop = -22,
                OffsetBottom = -3,
                HorizontalAlignment = HorizontalAlignment.Center,
                MouseFilter = MouseFilterEnum.Ignore,
            };
            UiTheme.StyleLabel(_name, 14, UiTheme.Ink);
            inner.AddChild(_name);
        }

        public void SetState(string title, bool selected)
        {
            _name.Text = title;
            Root.AddThemeStyleboxOverride("normal", selected ? _selectedBox : _idleBox);
            Root.AddThemeStyleboxOverride("hover", selected ? _selectedBox : _hoverBox);
            Root.AddThemeStyleboxOverride("pressed", _selectedBox);
            _name.AddThemeColorOverride("font_color", selected ? UiTheme.TerracottaDeep : UiTheme.Ink);
        }
    }
}
