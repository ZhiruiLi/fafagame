using Fafagame.Sim;
using Godot;

namespace Fafagame.View.UI;

public partial class ItemSlotButton : Button
{
    public int SlotIndex { get; }
    public event Action<int, bool>? LeftClicked;
    public event Action<int>? RightClicked;
    public event Action<ItemSlotButton, bool>? HoverChanged;

    private readonly UiIcon _silhouette;
    private readonly UiIcon _icon;
    private readonly Label _keyLabel;
    private readonly Label _countLabel;

    private readonly StyleBoxFlat _emptyIdle;
    private readonly StyleBoxFlat _emptyHover;
    private readonly StyleBoxFlat _filledIdle;
    private readonly StyleBoxFlat _filledHover;
    private readonly StyleBoxFlat _selectedBox;
    private readonly StyleBoxFlat _lockedBox;

    private IconKind? _emptySilhouette;
    private SlotMode _lastMode = (SlotMode)(-1);
    private bool _hovered;

    public ItemSlotButton(int slotIndex, float size = 64f, string keyHint = "", IconKind? emptySilhouette = null)
    {
        SlotIndex = slotIndex;
        _emptySilhouette = emptySilhouette;

        CustomMinimumSize = new Vector2(size, size);
        PivotOffset = new Vector2(size * 0.5f, size * 0.5f);
        FocusMode = FocusModeEnum.None;
        MouseDefaultCursorShape = CursorShape.PointingHand;

        _emptyIdle = SlotBox(new Color("#DAC5A4"), new Color("#9E805E"), 2, 10, topRim: 3);
        _emptyHover = SlotBox(new Color("#E6D4B6"), new Color("#C0885B"), 2, 10, topRim: 3);
        _filledIdle = SlotBox(new Color("#F9EEDB"), new Color("#B39069"), 2, 10, topRim: 2);
        _filledHover = SlotBox(new Color("#FFF8EB"), UiTheme.Terracotta, 2, 10, topRim: 2);
        _selectedBox = SlotBox(new Color("#FFFDF6"), new Color("#D44F33"), 3, 10, topRim: 3);
        _lockedBox = SlotBox(new Color(0.76f, 0.68f, 0.56f, 0.58f), new Color(0.55f, 0.45f, 0.36f, 0.55f), 2, 10, topRim: 2);

        var inner = new Control { AnchorRight = 1, AnchorBottom = 1, MouseFilter = MouseFilterEnum.Ignore };
        AddChild(inner);

        var iconSize = size * 0.58f;
        _silhouette = new UiIcon(emptySilhouette ?? IconKind.Lock, iconSize)
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 0.5f,
            AnchorBottom = 0.5f,
            OffsetLeft = -iconSize * 0.5f,
            OffsetRight = iconSize * 0.5f,
            OffsetTop = -iconSize * 0.5f,
            OffsetBottom = iconSize * 0.5f,
            Modulate = new Color(0.32f, 0.24f, 0.19f, 0.32f),
            Visible = emptySilhouette.HasValue,
        };
        inner.AddChild(_silhouette);

        _icon = new UiIcon(IconKind.Hand, iconSize)
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 0.5f,
            AnchorBottom = 0.5f,
            OffsetLeft = -iconSize * 0.5f,
            OffsetRight = iconSize * 0.5f,
            OffsetTop = -iconSize * 0.5f - 1f,
            OffsetBottom = iconSize * 0.5f - 1f,
            Visible = false,
        };
        inner.AddChild(_icon);

        _keyLabel = new Label
        {
            Text = keyHint,
            Position = new Vector2(6f, 4f),
            MouseFilter = MouseFilterEnum.Ignore,
            Visible = !string.IsNullOrEmpty(keyHint),
        };
        UiTheme.StyleLabel(_keyLabel, 11, UiTheme.InkMuted);
        inner.AddChild(_keyLabel);

        _countLabel = new Label
        {
            AnchorLeft = 1f,
            AnchorRight = 1f,
            AnchorTop = 1f,
            AnchorBottom = 1f,
            OffsetLeft = -40f,
            OffsetRight = -7f,
            OffsetTop = -22f,
            OffsetBottom = -4f,
            HorizontalAlignment = HorizontalAlignment.Right,
            VerticalAlignment = VerticalAlignment.Bottom,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        _countLabel.AddThemeFontOverride("font", UiTheme.Font);
        _countLabel.AddThemeFontSizeOverride("font_size", 13);
        _countLabel.AddThemeColorOverride("font_color", UiTheme.Ink);
        _countLabel.AddThemeColorOverride("font_outline_color", UiTheme.CreamText);
        _countLabel.AddThemeConstantOverride("outline_size", 3);
        inner.AddChild(_countLabel);

        MouseEntered += () =>
        {
            _hovered = true;
            HoverChanged?.Invoke(this, true);
        };
        MouseExited += () =>
        {
            _hovered = false;
            HoverChanged?.Invoke(this, false);
        };
        GuiInput += OnSlotGuiInput;
    }

    public void SetKeyHint(string keyHint)
    {
        _keyLabel.Text = keyHint;
        _keyLabel.Visible = !string.IsNullOrEmpty(keyHint);
    }

    public void ShowItem(ItemDef? def, int count, bool selected = false, bool locked = false, bool ghosted = false)
    {
        if (locked)
        {
            ApplyMode(SlotMode.Locked);
            MouseDefaultCursorShape = CursorShape.Arrow;
            _icon.Visible = false;
            _silhouette.Kind = IconKind.Lock;
            _silhouette.Modulate = new Color(0.32f, 0.24f, 0.19f, 0.42f);
            _silhouette.Visible = true;
            _countLabel.Text = "";
            Scale = Vector2.One;
            Modulate = Colors.White;
            return;
        }

        MouseDefaultCursorShape = CursorShape.PointingHand;
        var hasItem = def != null && count > 0;
        var mode = selected
            ? SlotMode.Selected
            : hasItem
                ? SlotMode.Filled
                : SlotMode.Empty;
        ApplyMode(mode);

        if (hasItem && def != null)
        {
            _icon.Kind = ItemIcons.Resolve(def.Icon);
            _icon.Visible = true;
            _silhouette.Visible = false;
            _countLabel.Text = count > 1 ? count.ToString() : "";
        }
        else
        {
            _icon.Visible = false;
            _countLabel.Text = "";
            if (_emptySilhouette is IconKind sil)
            {
                _silhouette.Kind = sil;
                _silhouette.Modulate = new Color(0.32f, 0.24f, 0.19f, 0.30f);
                _silhouette.Visible = true;
            }
            else
            {
                _silhouette.Visible = false;
            }
        }

        _keyLabel.AddThemeColorOverride("font_color", selected ? new Color("#D44F33") : UiTheme.InkMuted);
        Scale = selected ? new Vector2(1.06f, 1.06f) : Vector2.One;
        Modulate = ghosted ? new Color(1f, 1f, 1f, 0.42f) : Colors.White;
    }

    public bool IsHoveredSlot => _hovered;

    private void OnSlotGuiInput(InputEvent @event)
    {
        if (@event is not InputEventMouseButton mb || !mb.Pressed) return;
        if (mb.ButtonIndex == MouseButton.Left)
        {
            LeftClicked?.Invoke(SlotIndex, mb.ShiftPressed);
            AcceptEvent();
        }
        else if (mb.ButtonIndex == MouseButton.Right)
        {
            RightClicked?.Invoke(SlotIndex);
            AcceptEvent();
        }
    }

    private void ApplyMode(SlotMode mode)
    {
        if (_lastMode == mode) return;
        _lastMode = mode;
        switch (mode)
        {
            case SlotMode.Empty:
                AddThemeStyleboxOverride("normal", _emptyIdle);
                AddThemeStyleboxOverride("hover", _emptyHover);
                AddThemeStyleboxOverride("pressed", _emptyHover);
                break;
            case SlotMode.Filled:
                AddThemeStyleboxOverride("normal", _filledIdle);
                AddThemeStyleboxOverride("hover", _filledHover);
                AddThemeStyleboxOverride("pressed", _selectedBox);
                break;
            case SlotMode.Selected:
                AddThemeStyleboxOverride("normal", _selectedBox);
                AddThemeStyleboxOverride("hover", _selectedBox);
                AddThemeStyleboxOverride("pressed", _selectedBox);
                break;
            case SlotMode.Locked:
                AddThemeStyleboxOverride("normal", _lockedBox);
                AddThemeStyleboxOverride("hover", _lockedBox);
                AddThemeStyleboxOverride("pressed", _lockedBox);
                break;
        }
    }

    private static StyleBoxFlat SlotBox(Color bg, Color border, int borderW, int radius, int topRim)
    {
        var box = new StyleBoxFlat
        {
            BgColor = bg,
            BorderColor = border,
            BorderWidthTop = topRim,
            BorderWidthBottom = borderW,
            BorderWidthLeft = borderW,
            BorderWidthRight = borderW,
            CornerRadiusTopLeft = radius,
            CornerRadiusTopRight = radius,
            CornerRadiusBottomLeft = radius,
            CornerRadiusBottomRight = radius,
        };
        return box;
    }

    private enum SlotMode
    {
        Empty,
        Filled,
        Selected,
        Locked,
    }
}
