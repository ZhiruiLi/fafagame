using Fafagame.Sim;
using Godot;

namespace Fafagame.View.UI;

public enum HudCue
{
    Stamina,
    Gold,
    Day,
    Hotbar,
}

public partial class HudView : Control
{
    public event Action<int>? SlotSelected;
    public event Action? BagRequested;

    private UiIcon _skyIcon = null!;
    private Label _dayLabel = null!;
    private Label _timeLabel = null!;
    private PanelContainer _goldPill = null!;
    private Label _goldLabel = null!;
    private PanelContainer _staminaTrack = null!;
    private ColorRect _staminaFill = null!;
    private Label _staminaText = null!;
    private Label _guideTitle = null!;
    private Label _guideBody = null!;
    private Button _bagBtn = null!;
    private PanelContainer _hotbar = null!;
    private readonly List<HotbarSlot> _slots = new();
    private PanelContainer _fishBanner = null!;
    private Label _fishLabel = null!;
    private PanelContainer _fishKey = null!;
    private float _displayStaminaRatio = 1f;
    private const float StaminaTrackWidth = 228f;
    private bool _statsReady;
    private int _seenStamina;
    private int _seenGold;
    private int _seenDay;
    private string _seenSlots = "";
    private readonly double[] _cueUntil = new double[4];
    private readonly bool[] _cueDeny = new bool[4];
    private readonly bool[] _cueGain = new bool[4];

    public override void _Ready()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        MouseFilter = MouseFilterEnum.Ignore;

        BuildTopLeftStatus();
        BuildTopRightGuide();
        BuildHotbar();
        BuildFishBanner();
    }

    public void Refresh(SimWorld world, string guideText, bool dimmedByOverlay, bool hideHotbar)
    {
        EnsureHotbar(world.HotbarSlots);
        Modulate = dimmedByOverlay ? new Color(1, 1, 1, 0.55f) : Colors.White;
        _hotbar.Visible = !hideHotbar;

        var t = world.Text;
        _skyIcon.Kind = world.Hour >= 18 ? IconKind.Moon : IconKind.Sun;
        _dayLabel.Text = string.Format(t.Day, world.Day);
        _timeLabel.Text = string.Format(t.Time, world.Hour, world.Minute);
        _goldLabel.Text = string.Format(t.Gold, world.Gold);
        NoticeStats(world);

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

        for (var i = 0; i < _slots.Count; i++)
        {
            var stack = world.Bag.Slot(i);
            var def = stack == null ? null : world.Catalog.Find(stack.Id);
            _slots[i].Show(def, stack?.Count ?? 0, i == world.SelectedSlot);
        }

        PlayCue(_staminaTrack, HudCue.Stamina);
        PlayCue(_goldPill, HudCue.Gold);
        PlayCue(_dayLabel, HudCue.Day);
        PlayCue(_hotbar, HudCue.Hotbar);
    }

    public void Cue(HudCue cue, bool denied, bool gain = false)
    {
        var index = (int)cue;
        var now = Time.GetTicksMsec() / 1000.0;
        var duration = denied ? 0.46 : 0.32;
        _cueUntil[index] = Math.Max(_cueUntil[index], now + duration);
        _cueDeny[index] = denied;
        _cueGain[index] = gain && !denied;
    }

    private void NoticeStats(SimWorld world)
    {
        var slots = SlotSignature(world);
        if (!_statsReady)
        {
            _seenStamina = world.Stamina;
            _seenGold = world.Gold;
            _seenDay = world.Day;
            _seenSlots = slots;
            _statsReady = true;
            return;
        }

        if (world.Stamina != _seenStamina)
            Cue(HudCue.Stamina, denied: false, gain: world.Stamina > _seenStamina);
        if (world.Gold != _seenGold)
            Cue(HudCue.Gold, denied: false, gain: world.Gold > _seenGold);
        if (world.Day != _seenDay)
            Cue(HudCue.Day, denied: false, gain: true);
        if (slots != _seenSlots)
            Cue(HudCue.Hotbar, denied: false, gain: true);

        _seenStamina = world.Stamina;
        _seenGold = world.Gold;
        _seenDay = world.Day;
        _seenSlots = slots;
    }

    private static string SlotSignature(SimWorld world)
    {
        var parts = new string[world.Bag.Capacity];
        for (var i = 0; i < parts.Length; i++)
        {
            var slot = world.Bag.Slot(i);
            parts[i] = slot == null ? "-" : slot.Id + ":" + slot.Count;
        }
        return string.Join("|", parts);
    }

    private void PlayCue(Control node, HudCue cue)
    {
        var index = (int)cue;
        var now = Time.GetTicksMsec() / 1000.0;
        if (now >= _cueUntil[index])
        {
            node.Scale = Vector2.One;
            node.RotationDegrees = 0;
            node.Modulate = Colors.White;
            return;
        }

        var remain = (float)(_cueUntil[index] - now);
        var amp = _cueDeny[index] ? 1f : 0.6f;
        node.PivotOffset = node.Size.X > 1f ? node.Size * 0.5f : node.CustomMinimumSize * 0.5f;
        node.Scale = Vector2.One * (1f + Mathf.Sin(remain * 26f) * 0.05f * amp);
        node.RotationDegrees = _cueDeny[index] ? Mathf.Sin(remain * 42f) * 2.6f : 0f;
        node.Modulate = _cueDeny[index]
            ? new Color(1f, 0.72f, 0.66f)
            : _cueGain[index]
                ? new Color(0.82f, 1f, 0.84f)
                : new Color(1f, 0.9f, 0.78f);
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

        _goldPill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        _goldPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(new Color("#FFF1CF"), new Color("#E0B861"), 1, 9, 2));
        var goldRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        goldRow.AddThemeConstantOverride("separation", 4);
        goldRow.AddChild(new UiIcon(IconKind.Coin, 18));
        _goldLabel = UiTheme.MakeLabel("", 16, UiTheme.Ink);
        goldRow.AddChild(_goldLabel);
        _goldPill.AddChild(goldRow);
        row1.AddChild(_goldPill);

        var row2 = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row2.AddThemeConstantOverride("separation", 8);
        col.AddChild(row2);

        row2.AddChild(new UiIcon(IconKind.Stamina, 20));
        _staminaTrack = new PanelContainer
        {
            CustomMinimumSize = new Vector2(StaminaTrackWidth + 6f, 24f),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _staminaTrack.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.WoodDark, new Color("#6E5244"), 1, 3, 3, radius: 9));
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
        _staminaTrack.AddChild(trackArea);
        row2.AddChild(_staminaTrack);
    }

    private void BuildTopRightGuide()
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
    }

    private HBoxContainer _hotbarRow = null!;

    private void BuildHotbar()
    {
        _hotbar = new PanelContainer
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 1,
            AnchorBottom = 1,
            OffsetLeft = -360,
            OffsetRight = 360,
            OffsetTop = -92,
            OffsetBottom = -12,
        };
        _hotbar.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(0.29f, 0.21f, 0.17f, 0.90f), new Color("#7A5C49"), 2, 14, 8));
        AddChild(_hotbar);

        _hotbarRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _hotbarRow.AddThemeConstantOverride("separation", 6);
        _hotbar.AddChild(_hotbarRow);

        _bagBtn = UiTheme.MakeButton("", primary: false, fontSize: 14);
        _bagBtn.CustomMinimumSize = new Vector2(72, 64);
        _bagBtn.Pressed += () => BagRequested?.Invoke();
    }

    private void EnsureHotbar(int count)
    {
        if (_slots.Count == count) return;
        foreach (var slot in _slots)
            slot.Root.QueueFree();
        _slots.Clear();
        if (_bagBtn.GetParent() == _hotbarRow)
            _hotbarRow.RemoveChild(_bagBtn);

        var width = count * 78 + 86;
        _hotbar.OffsetLeft = -width * 0.5f;
        _hotbar.OffsetRight = width * 0.5f;
        for (var i = 0; i < count; i++)
        {
            var index = i;
            var slot = new HotbarSlot(i + 1, () => SlotSelected?.Invoke(index));
            _slots.Add(slot);
            _hotbarRow.AddChild(slot.Root);
        }
        _hotbarRow.AddChild(_bagBtn);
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

    private sealed class HotbarSlot
    {
        public Button Root { get; }
        private readonly UiIcon _icon;
        private readonly Label _count;
        private readonly StyleBoxFlat _selectedBox;
        private readonly StyleBoxFlat _idleBox;
        private readonly StyleBoxFlat _hoverBox;

        public HotbarSlot(int number, Action onClick)
        {
            _selectedBox = UiTheme.Card(UiTheme.Paper, UiTheme.Terracotta, 3, 8, 6, shadow: false);
            _idleBox = UiTheme.Card(new Color(0.95f, 0.90f, 0.81f, 0.92f), new Color("#B89F7D"), 1, 8, 6, shadow: false);
            _hoverBox = UiTheme.Card(UiTheme.PaperWarm, UiTheme.Terracotta, 2, 8, 6, shadow: false);

            Root = new Button
            {
                CustomMinimumSize = new Vector2(72, 64),
                FocusMode = FocusModeEnum.None,
                MouseDefaultCursorShape = CursorShape.PointingHand,
            };
            Root.Pressed += onClick;

            var inner = new Control { AnchorRight = 1, AnchorBottom = 1, MouseFilter = MouseFilterEnum.Ignore };
            Root.AddChild(inner);

            var badge = new Label
            {
                Text = number.ToString(),
                Position = new Vector2(6, 2),
                MouseFilter = MouseFilterEnum.Ignore,
            };
            UiTheme.StyleLabel(badge, 12, UiTheme.InkMuted);
            inner.AddChild(badge);

            _icon = new UiIcon(IconKind.Hand, 28)
            {
                AnchorLeft = 0.5f,
                AnchorRight = 0.5f,
                OffsetLeft = -14,
                OffsetRight = 14,
                OffsetTop = 16,
                OffsetBottom = 44,
                Visible = false,
            };
            inner.AddChild(_icon);

            _count = new Label
            {
                AnchorLeft = 0,
                AnchorRight = 1,
                AnchorTop = 1,
                AnchorBottom = 1,
                OffsetTop = -18,
                OffsetBottom = -2,
                HorizontalAlignment = HorizontalAlignment.Right,
                MouseFilter = MouseFilterEnum.Ignore,
            };
            UiTheme.StyleLabel(_count, 13, UiTheme.Ink);
            inner.AddChild(_count);
        }

        public void Show(ItemDef? def, int count, bool selected)
        {
            Root.AddThemeStyleboxOverride("normal", selected ? _selectedBox : _idleBox);
            Root.AddThemeStyleboxOverride("hover", selected ? _selectedBox : _hoverBox);
            Root.AddThemeStyleboxOverride("pressed", _selectedBox);
            if (def == null || count <= 0)
            {
                _icon.Visible = false;
                _count.Text = "";
                return;
            }

            _icon.Kind = ItemIcons.Resolve(def.Icon);
            _icon.Visible = true;
            _count.Text = count > 1 ? count.ToString() : "";
        }
    }
}
