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
    public event Action<int>? SlotQuickUsed;
    public event Action? HandSlotClicked;
    public event Action? BagRequested;

    private UiIcon _skyIcon = null!;
    private Label _dayLabel = null!;
    private Label _timeLabel = null!;
    private PanelContainer _goldPill = null!;
    private Label _goldLabel = null!;
    private Label _guideTitle = null!;
    private Label _guideBody = null!;

    private PanelContainer _statusCard = null!;
    private PanelContainer _guideCard = null!;

    private HBoxContainer _bottomDock = null!;
    private PanelContainer _hotbarTray = null!;
    private HBoxContainer _hotbarRow = null!;
    private readonly List<ItemSlotButton> _slots = new();

    private PanelContainer _equipTray = null!;
    private ItemSlotButton _handSlot = null!;
    private ItemSlotButton _packSlot = null!;

    private PanelContainer _heldBanner = null!;
    private Label _heldLabel = null!;

    private PanelContainer _staminaCard = null!;
    private ColorRect _staminaFill = null!;
    private Label _staminaNum = null!;
    private Label _staminaMaxLabel = null!;
    private const float StaminaBarHeight = 56f;

    private PanelContainer _fishBanner = null!;
    private Label _fishLabel = null!;
    private PanelContainer _fishKey = null!;

    private ItemTooltipOverlay? _tooltip;
    private SimWorld? _lastWorld;

    private float _displayStaminaRatio = 1f;
    private bool _statsReady;
    private int _seenStamina;
    private int _seenGold;
    private int _seenDay;
    private int _seenSelected = -1;
    private string _seenSlots = "";
    private double _heldFlashUntil;
    private readonly double[] _cueUntil = new double[4];
    private readonly bool[] _cueDeny = new bool[4];
    private readonly bool[] _cueGain = new bool[4];

    public void BindTooltip(ItemTooltipOverlay tooltip) => _tooltip = tooltip;

    public override void _Ready()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        MouseFilter = MouseFilterEnum.Ignore;

        BuildTopRightCluster();
        BuildBottomDock();
        BuildHeldBanner();
        BuildFishBanner();
    }

    public void Refresh(SimWorld world, string guideText, bool dimmedByOverlay, bool hideHotbar)
    {
        _lastWorld = world;
        EnsureHotbar(world.HotbarSlots);
        Modulate = dimmedByOverlay ? new Color(1, 1, 1, 0.52f) : Colors.White;
        _bottomDock.Visible = !hideHotbar;
        _heldBanner.Visible = !hideHotbar && !dimmedByOverlay;

        var t = world.Text;
        var p = t.Prompts;
        _skyIcon.Kind = world.Hour >= 18 ? IconKind.Moon : IconKind.Sun;
        _dayLabel.Text = string.Format(t.Day, world.Day);
        _timeLabel.Text = string.Format(t.Time, world.Hour, world.Minute);
        _goldLabel.Text = string.Format(t.Gold, world.Gold);
        NoticeStats(world);

        var targetRatio = Mathf.Clamp((float)world.Stamina / Math.Max(1, world.StaminaMax), 0f, 1f);
        _displayStaminaRatio = Mathf.Lerp(_displayStaminaRatio, targetRatio, 0.28f);
        var fillH = StaminaBarHeight * _displayStaminaRatio;
        _staminaFill.Position = new Vector2(0f, StaminaBarHeight - fillH);
        _staminaFill.Size = new Vector2(18f, fillH);
        _staminaFill.Color = world.Stamina <= 20
            ? UiTheme.Berry
            : world.Stamina <= 45
                ? UiTheme.Amber
                : UiTheme.Leaf;
        _staminaNum.Text = world.Stamina.ToString();
        _staminaNum.AddThemeColorOverride("font_color", world.Stamina <= 20 ? UiTheme.Berry : UiTheme.Ink);
        _staminaMaxLabel.Text = $"/{world.StaminaMax}";

        _guideTitle.Text = p.GuideHeader;
        _guideBody.Text = guideText;
        _guideCard.Visible = !string.IsNullOrWhiteSpace(guideText);

        for (var i = 0; i < _slots.Count; i++)
        {
            var stack = world.Bag.Slot(i);
            var def = stack == null ? null : world.Catalog.Find(stack.Id);
            _slots[i].ShowItem(def, stack?.Count ?? 0, selected: i == world.SelectedSlot);
        }

        var heldStack = world.HeldStack;
        var heldDef = world.HeldDef;
        _handSlot.SetKeyHint(p.HeldPrefix);
        _handSlot.ShowItem(heldDef, heldStack?.Count ?? 0, selected: heldDef != null);

        var packDef = world.EquippedPackDef;
        _packSlot.SetKeyHint("I");
        _packSlot.ShowItem(packDef, packDef != null ? 1 : 0, selected: false);

        if (heldDef != null && heldStack != null)
        {
            _heldLabel.Text = heldStack.Count > 1
                ? $"{p.HeldPrefix}：{heldDef.Name} ×{heldStack.Count}"
                : $"{p.HeldPrefix}：{heldDef.Name}";
        }
        else
        {
            _heldLabel.Text = $"{p.HeldPrefix}：{p.EmptyHands}";
        }

        UpdateHeldBanner(dimmedByOverlay || hideHotbar);
        UpdateHoverTooltip(dimmedByOverlay || hideHotbar);

        PlayCue(_staminaCard, HudCue.Stamina, lowShake: world.Stamina <= 20);
        PlayCue(_goldPill, HudCue.Gold);
        PlayCue(_dayLabel, HudCue.Day);
        PlayCue(_hotbarTray, HudCue.Hotbar);
        PlayCue(_handSlot, HudCue.Hotbar);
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
        var now = Time.GetTicksMsec() / 1000.0;
        if (!_statsReady)
        {
            _seenStamina = world.Stamina;
            _seenGold = world.Gold;
            _seenDay = world.Day;
            _seenSelected = world.SelectedSlot;
            _seenSlots = slots;
            _statsReady = true;
            _heldFlashUntil = now + 2.0;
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
        if (world.SelectedSlot != _seenSelected || slots != _seenSlots)
            _heldFlashUntil = now + 1.8;

        _seenStamina = world.Stamina;
        _seenGold = world.Gold;
        _seenDay = world.Day;
        _seenSelected = world.SelectedSlot;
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
        return string.Join("|", parts) + "@" + (world.EquippedPackId ?? "");
    }

    private void UpdateHeldBanner(bool hidden)
    {
        if (hidden)
        {
            _heldBanner.Visible = false;
            return;
        }

        var now = Time.GetTicksMsec() / 1000.0;
        var flash = _heldFlashUntil > now ? 1f : 0.88f;
        _heldBanner.Visible = true;
        _heldBanner.Modulate = new Color(1f, 1f, 1f, flash);
        var min = _heldBanner.GetCombinedMinimumSize();
        _heldBanner.Size = min;
        var hasLayout = _hotbarTray.Size.X > 1f;
        var centerX = hasLayout
            ? _hotbarTray.GlobalPosition.X + _hotbarTray.Size.X * 0.5f
            : GetViewportRect().Size.X * 0.5f;
        var topY = hasLayout
            ? _hotbarTray.GlobalPosition.Y - min.Y - 8f
            : GetViewportRect().Size.Y - 96f - min.Y - 8f;
        _heldBanner.Position = new Vector2(centerX - min.X * 0.5f, topY);
    }

    private void UpdateHoverTooltip(bool blocked)
    {
        if (_tooltip == null || _lastWorld == null) return;
        if (blocked)
        {
            _tooltip.ClearIfOwner(this);
            return;
        }

        foreach (var slot in _slots)
        {
            if (!slot.IsHoveredSlot) continue;
            var stack = _lastWorld.Bag.Slot(slot.SlotIndex);
            var def = stack == null ? null : _lastWorld.Catalog.Find(stack.Id);
            if (def != null && stack != null)
                _tooltip.ShowItem(this, _lastWorld, def, stack.Count);
            else
                _tooltip.ClearIfOwner(this);
            return;
        }

        if (_handSlot.IsHoveredSlot)
        {
            var p = _lastWorld.Text.Prompts;
            var stack = _lastWorld.HeldStack;
            var def = _lastWorld.HeldDef;
            if (def != null && stack != null)
                _tooltip.ShowItem(this, _lastWorld, def, stack.Count);
            else
                _tooltip.ShowText(this, $"{p.HeldPrefix}：{p.EmptyHands}", p.HeldEmptyHint);
            return;
        }

        if (_packSlot.IsHoveredSlot)
        {
            var p = _lastWorld.Text.Prompts;
            var pack = _lastWorld.EquippedPackDef;
            if (pack != null)
                _tooltip.ShowItem(this, _lastWorld, pack, 1, p.PackSlotTooltip);
            else
                _tooltip.ShowText(this, p.BagPackSlotTitle, string.Format(p.BagCapacityPill, _lastWorld.Bag.Capacity), p.PackSlotTooltip);
            return;
        }

        _tooltip.ClearIfOwner(this);
    }

    private void PlayCue(Control node, HudCue cue, bool lowShake = false)
    {
        var index = (int)cue;
        var now = Time.GetTicksMsec() / 1000.0;
        if (now >= _cueUntil[index])
        {
            node.Scale = Vector2.One;
            node.RotationDegrees = lowShake ? Mathf.Sin((float)now * 18f) * 1.4f : 0f;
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
                ? new Color(0.84f, 1f, 0.86f)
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

    private void BuildTopRightCluster()
    {
        var wrap = new VBoxContainer
        {
            AnchorLeft = 1,
            AnchorRight = 1,
            OffsetLeft = -296,
            OffsetRight = -16,
            OffsetTop = 14,
            OffsetBottom = 180,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        wrap.AddThemeConstantOverride("separation", 6);
        AddChild(wrap);

        _statusCard = new PanelContainer
        {
            SizeFlagsHorizontal = SizeFlags.ShrinkEnd,
            CustomMinimumSize = new Vector2(268, 0),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _statusCard.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(1f, 0.98f, 0.92f, 0.95f), UiTheme.WoodBorder, 2, 14, 10));
        wrap.AddChild(_statusCard);

        var col = new VBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        col.AddThemeConstantOverride("separation", 6);
        _statusCard.AddChild(col);

        var row1 = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row1.AddThemeConstantOverride("separation", 6);
        col.AddChild(row1);

        _skyIcon = new UiIcon(IconKind.Sun, 20);
        row1.AddChild(_skyIcon);
        _dayLabel = UiTheme.MakeLabel("", 17, UiTheme.Ink);
        row1.AddChild(_dayLabel);

        row1.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore });

        var clockPill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        clockPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.PaperRecessed, null, 0, 8, 2));
        _timeLabel = UiTheme.MakeLabel("", 14, UiTheme.InkMuted, HorizontalAlignment.Center);
        clockPill.AddChild(_timeLabel);
        row1.AddChild(clockPill);

        col.AddChild(new ColorRect
        {
            Color = new Color("#E4D2B4"),
            CustomMinimumSize = new Vector2(0, 1),
            MouseFilter = MouseFilterEnum.Ignore,
        });

        var row2 = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.End };
        col.AddChild(row2);

        _goldPill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        _goldPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(new Color("#FFF1CF"), new Color("#E0B861"), 1, 10, 3));
        var goldRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        goldRow.AddThemeConstantOverride("separation", 5);
        goldRow.AddChild(new UiIcon(IconKind.Coin, 18));
        _goldLabel = UiTheme.MakeLabel("", 16, UiTheme.Ink);
        goldRow.AddChild(_goldLabel);
        _goldPill.AddChild(goldRow);
        row2.AddChild(_goldPill);

        _guideCard = new PanelContainer
        {
            SizeFlagsHorizontal = SizeFlags.ShrinkEnd,
            CustomMinimumSize = new Vector2(268, 0),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _guideCard.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(1f, 0.97f, 0.91f, 0.88f), UiTheme.WoodBorder, 2, 12, 8, shadow: false));
        wrap.AddChild(_guideCard);

        var guideRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        guideRow.AddThemeConstantOverride("separation", 6);
        _guideCard.AddChild(guideRow);

        var tag = new PanelContainer
        {
            SizeFlagsVertical = SizeFlags.ShrinkBegin,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        tag.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.Terracotta, null, 0, 7, 2, radius: 7));
        _guideTitle = UiTheme.MakeLabel("", 12, UiTheme.CreamText, HorizontalAlignment.Center);
        tag.AddChild(_guideTitle);
        guideRow.AddChild(tag);

        _guideBody = UiTheme.MakeLabel("", 13, UiTheme.Ink);
        _guideBody.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _guideBody.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        guideRow.AddChild(_guideBody);
    }

    private void BuildBottomDock()
    {
        _bottomDock = new HBoxContainer
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 1,
            AnchorBottom = 1,
            OffsetLeft = 0,
            OffsetRight = 0,
            OffsetTop = -92,
            OffsetBottom = -12,
            GrowHorizontal = GrowDirection.Both,
            Alignment = BoxContainer.AlignmentMode.Center,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _bottomDock.AddThemeConstantOverride("separation", 10);
        AddChild(_bottomDock);

        _hotbarTray = new PanelContainer();
        _hotbarTray.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(0.28f, 0.20f, 0.16f, 0.92f), new Color("#7A5C49"), 2, 14, 8));
        _bottomDock.AddChild(_hotbarTray);

        _hotbarRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        _hotbarRow.AddThemeConstantOverride("separation", 6);
        _hotbarTray.AddChild(_hotbarRow);

        _equipTray = new PanelContainer();
        _equipTray.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(0.28f, 0.20f, 0.16f, 0.92f), new Color("#7A5C49"), 2, 14, 8));
        _bottomDock.AddChild(_equipTray);

        var equipRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.Center };
        equipRow.AddThemeConstantOverride("separation", 8);
        _equipTray.AddChild(equipRow);

        _handSlot = new ItemSlotButton(-1, 64f, "", IconKind.Hand);
        _handSlot.LeftClicked += (_, _) => HandSlotClicked?.Invoke();
        _handSlot.RightClicked += _ =>
        {
            if (_lastWorld != null) SlotQuickUsed?.Invoke(_lastWorld.SelectedSlot);
        };
        equipRow.AddChild(_handSlot);

        _packSlot = new ItemSlotButton(-2, 64f, "I", IconKind.Bag);
        _packSlot.LeftClicked += (_, _) => BagRequested?.Invoke();
        _packSlot.RightClicked += _ => BagRequested?.Invoke();
        equipRow.AddChild(_packSlot);

        _staminaCard = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        _staminaCard.AddThemeStyleboxOverride("panel", UiTheme.Card(new Color(0.99f, 0.96f, 0.89f, 0.95f), UiTheme.WoodBorder, 2, 14, 10));
        _bottomDock.AddChild(_staminaCard);

        var staminaRow = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
        staminaRow.AddThemeConstantOverride("separation", 8);
        _staminaCard.AddChild(staminaRow);

        var barFrame = new PanelContainer
        {
            CustomMinimumSize = new Vector2(22f, StaminaBarHeight + 4f),
            SizeFlagsVertical = SizeFlags.ShrinkCenter,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        barFrame.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.WoodDark, new Color("#6E5244"), 1, 2, 2, radius: 7));
        staminaRow.AddChild(barFrame);

        var fillWell = new Control
        {
            CustomMinimumSize = new Vector2(18f, StaminaBarHeight),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _staminaFill = new ColorRect
        {
            Color = UiTheme.Leaf,
            Size = new Vector2(18f, StaminaBarHeight),
            MouseFilter = MouseFilterEnum.Ignore,
        };
        fillWell.AddChild(_staminaFill);
        barFrame.AddChild(fillWell);

        var statCol = new VBoxContainer
        {
            Alignment = BoxContainer.AlignmentMode.Center,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        statCol.AddThemeConstantOverride("separation", 1);
        staminaRow.AddChild(statCol);

        statCol.AddChild(new UiIcon(IconKind.Stamina, 18));
        _staminaNum = UiTheme.MakeLabel("100", 17, UiTheme.Ink, HorizontalAlignment.Center);
        statCol.AddChild(_staminaNum);
        _staminaMaxLabel = UiTheme.MakeLabel("/100", 11, UiTheme.InkMuted, HorizontalAlignment.Center);
        statCol.AddChild(_staminaMaxLabel);
    }

    private void BuildHeldBanner()
    {
        _heldBanner = new PanelContainer
        {
            Visible = false,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _heldBanner.AddThemeStyleboxOverride("panel", UiTheme.Pill(new Color(0.24f, 0.17f, 0.14f, 0.88f), new Color("#8A6B57"), 1, 12, 4, radius: 10));
        _heldLabel = UiTheme.MakeLabel("", 13, UiTheme.CreamText, HorizontalAlignment.Center);
        _heldBanner.AddChild(_heldLabel);
        AddChild(_heldBanner);
    }

    private void EnsureHotbar(int count)
    {
        if (_slots.Count == count) return;
        foreach (var slot in _slots)
            slot.QueueFree();
        _slots.Clear();

        for (var i = 0; i < count; i++)
        {
            var slot = new ItemSlotButton(i, 64f, (i + 1).ToString());
            slot.LeftClicked += (idx, _) => SlotSelected?.Invoke(idx);
            slot.RightClicked += idx => SlotQuickUsed?.Invoke(idx);
            _slots.Add(slot);
            _hotbarRow.AddChild(slot);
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
}
