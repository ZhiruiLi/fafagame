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

    private static readonly StyleBoxTexture EmptyIdle = UiTheme.Skin("slot_empty", 20);
    private static readonly StyleBoxTexture EmptyHover = UiTheme.Skin("slot_empty", 20, tint: new Color("#FFEACA"));
    private static readonly StyleBoxTexture FilledIdle = UiTheme.Skin("slot_filled", 20);
    private static readonly StyleBoxTexture FilledHover = UiTheme.Skin("slot_filled", 20, tint: new Color("#FFE0AB"));
    private static readonly StyleBoxTexture SelectedBox = UiTheme.Skin("slot_selected", 24);
    private static readonly StyleBoxTexture LockedBox = UiTheme.Skin("slot_empty", 20, tint: new Color("#C2B49BCC"));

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

        var inner = new Control { AnchorRight = 1, AnchorBottom = 1, MouseFilter = MouseFilterEnum.Ignore };
        AddChild(inner);

        var iconSize = size * 0.61f;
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

        // The PNG already has a 22+ px safe border. Use the full slot behind the labels.
        var itemSize = size * 0.96f;
        _icon = new UiIcon(IconKind.Hand, itemSize)
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 0.5f,
            AnchorBottom = 0.5f,
            OffsetLeft = -itemSize * 0.5f,
            OffsetRight = itemSize * 0.5f,
            OffsetTop = -itemSize * 0.5f,
            OffsetBottom = itemSize * 0.5f,
            Visible = false,
        };
        inner.AddChild(_icon);

        _keyLabel = new Label
        {
            Text = keyHint,
            Position = new Vector2(9f, 6f),
            MouseFilter = MouseFilterEnum.Ignore,
            Visible = !string.IsNullOrEmpty(keyHint),
        };
        UiTheme.StyleLabel(_keyLabel, 12, UiTheme.Ink);
        _keyLabel.AddThemeColorOverride("font_outline_color", UiTheme.CreamText);
        _keyLabel.AddThemeConstantOverride("outline_size", 4);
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
        if (_keyLabel.Text == keyHint) return;
        _keyLabel.Text = keyHint;
        _keyLabel.Visible = !string.IsNullOrEmpty(keyHint);
        if (keyHint.Length > 1)
        {
            _keyLabel.Position = new Vector2((CustomMinimumSize.X - _keyLabel.GetMinimumSize().X) / 2, -10);
            _keyLabel.AddThemeColorOverride("font_outline_color", UiTheme.WoodDark);
        }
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

        var keyColor = _keyLabel.Text.Length > 1 ? UiTheme.CreamText : selected ? new Color("#A3341D") : UiTheme.Ink;
        _keyLabel.AddThemeColorOverride("font_color", keyColor);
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
                AddThemeStyleboxOverride("normal", EmptyIdle);
                AddThemeStyleboxOverride("hover", EmptyHover);
                AddThemeStyleboxOverride("pressed", EmptyHover);
                break;
            case SlotMode.Filled:
                AddThemeStyleboxOverride("normal", FilledIdle);
                AddThemeStyleboxOverride("hover", FilledHover);
                AddThemeStyleboxOverride("pressed", SelectedBox);
                break;
            case SlotMode.Selected:
                AddThemeStyleboxOverride("normal", SelectedBox);
                AddThemeStyleboxOverride("hover", SelectedBox);
                AddThemeStyleboxOverride("pressed", SelectedBox);
                break;
            case SlotMode.Locked:
                AddThemeStyleboxOverride("normal", LockedBox);
                AddThemeStyleboxOverride("hover", LockedBox);
                AddThemeStyleboxOverride("pressed", LockedBox);
                break;
        }
    }

    private enum SlotMode
    {
        Empty,
        Filled,
        Selected,
        Locked,
    }
}
