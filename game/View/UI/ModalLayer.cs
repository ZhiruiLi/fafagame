using Fafagame.Sim;
using Godot;

namespace Fafagame.View.UI;

public enum ModalKind
{
    None,
    Bag,
    Shop,
}

public partial class ModalLayer : Control
{
    public ModalKind Active { get; private set; } = ModalKind.None;

    public event Action<int>? SelectSlotRequested;
    public event Action<int, int>? MoveSlotRequested;
    public event Action<int, int>? MoveOneRequested;
    public event Action<int>? QuickMoveRequested;
    public event Action? SortBagRequested;
    public event Action<int>? EatSlotRequested;
    public event Action<int>? EquipPackSlotRequested;
    public event Action? UnequipPackRequested;

    public event Action<string>? BuyRequested;
    public event Action<string, int>? SellRequested;

    private ColorRect _backdrop = null!;

    private PanelContainer _bagWindow = null!;
    private Label _bagTitle = null!;
    private Label _bagCapLabel = null!;
    private Button _bagSort = null!;
    private Button _bagClose = null!;
    private Label _hotbarRowLabel = null!;
    private GridContainer _hotbarGrid = null!;
    private Label _extraRowLabel = null!;
    private GridContainer _extraGrid = null!;
    private Label _equipHeader = null!;
    private ItemSlotButton _packEquipSlot = null!;
    private Label _packStatusLabel = null!;
    private Label _bagControlsLabel = null!;

    private readonly List<ItemSlotButton> _hotbarButtons = new();
    private readonly List<ItemSlotButton> _extraButtons = new();
    private int? _heldSlot;

    private PanelContainer _shopWindow = null!;
    private Label _shopTitle = null!;
    private Label _shopGold = null!;
    private Button _shopClose = null!;
    private VBoxContainer _shopBody = null!;

    private ItemTooltipOverlay? _tooltip;
    private SimWorld? _lastWorld;

    public void BindTooltip(ItemTooltipOverlay tooltip) => _tooltip = tooltip;

    public override void _Ready()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        Visible = false;
        MouseFilter = MouseFilterEnum.Stop;

        _backdrop = new ColorRect
        {
            AnchorRight = 1,
            AnchorBottom = 1,
            Color = new Color(0.14f, 0.09f, 0.07f, 0.44f),
            MouseFilter = MouseFilterEnum.Stop,
        };
        _backdrop.GuiInput += @event =>
        {
            if (@event is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
                Close();
        };
        AddChild(_backdrop);

        BuildBagWindow();
        BuildShopWindow();
    }

    public override void _Process(double delta)
    {
        if (Active == ModalKind.Bag && _lastWorld != null)
            SyncBagTooltip();
        _ = delta;
    }

    public void ToggleBag(SimWorld world)
    {
        if (Active == ModalKind.Bag)
        {
            Close();
            return;
        }
        Open(ModalKind.Bag, world);
    }

    public void OpenShop(SimWorld world) => Open(ModalKind.Shop, world);

    public void RefreshActive(SimWorld world)
    {
        if (Active == ModalKind.None) return;
        Open(Active, world);
    }

    public bool Close()
    {
        if (Active == ModalKind.None) return false;
        Active = ModalKind.None;
        _heldSlot = null;
        _tooltip?.SetCursorStack(null, 0);
        _tooltip?.ClearIfOwner(this);
        _bagWindow.Visible = false;
        _shopWindow.Visible = false;
        Visible = false;
        return true;
    }

    public void CuePackSlotDenied()
    {
        _packEquipSlot.Modulate = new Color(1f, 0.65f, 0.58f);
    }

    private void Open(ModalKind kind, SimWorld world)
    {
        _lastWorld = world;
        Active = kind;
        Visible = true;
        _bagWindow.Visible = kind == ModalKind.Bag;
        _shopWindow.Visible = kind == ModalKind.Shop;

        if (kind == ModalKind.Bag)
        {
            PopulateBag(world);
        }
        else if (kind == ModalKind.Shop)
        {
            _heldSlot = null;
            _tooltip?.SetCursorStack(null, 0);
            _tooltip?.ClearIfOwner(this);
            PopulateShop(world);
        }
    }

    private void BuildBagWindow()
    {
        _bagWindow = MakeCenteredWindow(606, 338);
        AddChild(_bagWindow);

        var col = new VBoxContainer();
        col.AddThemeConstantOverride("separation", 10);
        _bagWindow.AddChild(col);

        var header = new HBoxContainer();
        header.AddThemeConstantOverride("separation", 8);
        header.AddChild(new UiIcon(IconKind.Bag, 24));
        _bagTitle = UiTheme.MakeLabel("", 21, UiTheme.Ink);
        header.AddChild(_bagTitle);

        var capPill = new PanelContainer { SizeFlagsVertical = SizeFlags.ShrinkCenter };
        capPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.PaperRecessed, UiTheme.WoodBorder, 1, 9, 2));
        _bagCapLabel = UiTheme.MakeLabel("", 13, UiTheme.InkMuted);
        capPill.AddChild(_bagCapLabel);
        header.AddChild(capPill);

        header.AddChild(new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill });

        _bagSort = UiTheme.MakeButton("", primary: false, fontSize: 14);
        _bagSort.Pressed += () =>
        {
            _heldSlot = null;
            SortBagRequested?.Invoke();
        };
        header.AddChild(_bagSort);

        _bagClose = UiTheme.MakeButton("", primary: false, fontSize: 14);
        _bagClose.Pressed += () => Close();
        header.AddChild(_bagClose);
        col.AddChild(header);

        col.AddChild(MakeDivider());

        var split = new HBoxContainer();
        split.AddThemeConstantOverride("separation", 16);
        col.AddChild(split);

        var gridCol = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        gridCol.AddThemeConstantOverride("separation", 6);
        split.AddChild(gridCol);

        _hotbarRowLabel = UiTheme.MakeLabel("", 13, UiTheme.InkMuted);
        gridCol.AddChild(_hotbarRowLabel);

        _hotbarGrid = new GridContainer { Columns = 6 };
        _hotbarGrid.AddThemeConstantOverride("h_separation", 6);
        _hotbarGrid.AddThemeConstantOverride("v_separation", 6);
        gridCol.AddChild(_hotbarGrid);

        for (var i = 0; i < 6; i++)
        {
            var slot = new ItemSlotButton(i, 64f, (i + 1).ToString());
            slot.LeftClicked += OnBagSlotLeftClicked;
            slot.RightClicked += OnBagSlotRightClicked;
            _hotbarButtons.Add(slot);
            _hotbarGrid.AddChild(slot);
        }

        _extraRowLabel = UiTheme.MakeLabel("", 13, UiTheme.InkMuted);
        gridCol.AddChild(_extraRowLabel);

        _extraGrid = new GridContainer { Columns = 6 };
        _extraGrid.AddThemeConstantOverride("h_separation", 6);
        _extraGrid.AddThemeConstantOverride("v_separation", 6);
        gridCol.AddChild(_extraGrid);

        for (var i = 6; i < 12; i++)
        {
            var slot = new ItemSlotButton(i, 64f);
            slot.LeftClicked += OnBagSlotLeftClicked;
            slot.RightClicked += OnBagSlotRightClicked;
            _extraButtons.Add(slot);
            _extraGrid.AddChild(slot);
        }

        split.AddChild(new ColorRect
        {
            Color = new Color("#DECBB0"),
            CustomMinimumSize = new Vector2(2, 0),
            MouseFilter = MouseFilterEnum.Ignore,
        });

        var equipCol = new VBoxContainer
        {
            CustomMinimumSize = new Vector2(132, 0),
            Alignment = BoxContainer.AlignmentMode.Center,
        };
        equipCol.AddThemeConstantOverride("separation", 8);
        split.AddChild(equipCol);

        _equipHeader = UiTheme.MakeLabel("", 13, UiTheme.InkMuted, HorizontalAlignment.Center);
        equipCol.AddChild(_equipHeader);

        var equipCenter = new CenterContainer();
        _packEquipSlot = new ItemSlotButton(-10, 72f, "", IconKind.Bag);
        _packEquipSlot.LeftClicked += (_, _) => OnPackEquipSlotClicked();
        _packEquipSlot.RightClicked += _ => OnPackEquipSlotClicked();
        equipCenter.AddChild(_packEquipSlot);
        equipCol.AddChild(equipCenter);

        _packStatusLabel = UiTheme.MakeLabel("", 13, UiTheme.Ink, HorizontalAlignment.Center);
        _packStatusLabel.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        equipCol.AddChild(_packStatusLabel);

        col.AddChild(MakeDivider());

        _bagControlsLabel = UiTheme.MakeLabel("", 12, UiTheme.InkMuted, HorizontalAlignment.Center);
        col.AddChild(_bagControlsLabel);
    }

    private void PopulateBag(SimWorld world)
    {
        var t = world.Text;
        var p = t.Prompts;
        _bagTitle.Text = p.BagTitle;
        _bagCapLabel.Text = string.Format(p.BagCapacityPill, world.Bag.Capacity);
        _bagSort.Text = p.BagSort;
        _bagClose.Text = $"{t.Close} [{p.KeyClose}]";
        _hotbarRowLabel.Text = p.BagHotbarRow;
        _equipHeader.Text = p.BagEquipHeader;
        _bagControlsLabel.Text = p.BagControlsHint;

        if (_heldSlot is int h && (h < 0 || h >= world.Bag.Capacity || world.Bag.Slot(h) == null))
            _heldSlot = null;

        for (var i = 0; i < _hotbarButtons.Count; i++)
        {
            var stack = world.Bag.Slot(i);
            var def = stack == null ? null : world.Catalog.Find(stack.Id);
            _hotbarButtons[i].ShowItem(
                def,
                stack?.Count ?? 0,
                selected: i == world.SelectedSlot,
                locked: false,
                ghosted: _heldSlot == i);
        }

        var expanded = world.Bag.Capacity > world.HotbarSlots;
        _extraRowLabel.Text = expanded ? p.BagExtraRow : $"{p.BagExtraRow} · {p.BagLockedHint}";

        EnsureExtraSlots(Math.Max(6, world.Bag.Capacity - world.HotbarSlots));
        for (var i = 0; i < _extraButtons.Count; i++)
        {
            var slotIndex = world.HotbarSlots + i;
            if (slotIndex >= world.Bag.Capacity)
            {
                _extraButtons[i].ShowItem(null, 0, selected: false, locked: true);
                continue;
            }

            var stack = world.Bag.Slot(slotIndex);
            var def = stack == null ? null : world.Catalog.Find(stack.Id);
            _extraButtons[i].ShowItem(
                def,
                stack?.Count ?? 0,
                selected: false,
                locked: false,
                ghosted: _heldSlot == slotIndex);
        }

        var packDef = world.EquippedPackDef;
        _packEquipSlot.ShowItem(packDef, packDef != null ? 1 : 0, selected: packDef != null);
        _packStatusLabel.Text = packDef != null
            ? $"{packDef.Name} · {string.Format(p.BagCapacityPill, world.Bag.Capacity)}"
            : p.BagPackSlotEmpty;

        if (_heldSlot is int heldIdx)
        {
            var heldStack = world.Bag.Slot(heldIdx);
            var heldDef = heldStack == null ? null : world.Catalog.Find(heldStack.Id);
            _tooltip?.SetCursorStack(heldDef, heldStack?.Count ?? 0);
        }
        else
        {
            _tooltip?.SetCursorStack(null, 0);
        }

        SyncBagTooltip();
    }

    private void EnsureExtraSlots(int extraCount)
    {
        var cols = 6;
        var rows = Math.Max(1, (extraCount + cols - 1) / cols);
        var needed = rows * cols;
        while (_extraButtons.Count < needed)
        {
            var slotIndex = 6 + _extraButtons.Count;
            var slot = new ItemSlotButton(slotIndex, 64f);
            slot.LeftClicked += OnBagSlotLeftClicked;
            slot.RightClicked += OnBagSlotRightClicked;
            _extraButtons.Add(slot);
            _extraGrid.AddChild(slot);
        }
    }

    private void OnBagSlotLeftClicked(int index, bool shift)
    {
        if (_lastWorld == null || index < 0 || index >= _lastWorld.Bag.Capacity) return;

        if (shift)
        {
            _heldSlot = null;
            if (_lastWorld.Bag.Capacity > _lastWorld.HotbarSlots)
                QuickMoveRequested?.Invoke(index);
            else if (index != _lastWorld.SelectedSlot)
                MoveSlotRequested?.Invoke(_lastWorld.SelectedSlot, index);
            return;
        }

        if (_heldSlot == null)
        {
            if (_lastWorld.Bag.Slot(index) != null)
            {
                _heldSlot = index;
                PopulateBag(_lastWorld);
            }
            else if (index < _lastWorld.HotbarSlots)
            {
                SelectSlotRequested?.Invoke(index);
            }
            return;
        }

        var src = _heldSlot.Value;
        _heldSlot = null;
        if (src == index)
        {
            PopulateBag(_lastWorld);
            return;
        }

        MoveSlotRequested?.Invoke(src, index);
    }

    private void OnBagSlotRightClicked(int index)
    {
        if (_lastWorld == null || index < 0 || index >= _lastWorld.Bag.Capacity) return;

        if (_heldSlot is int src)
        {
            if (src == index)
            {
                _heldSlot = null;
                PopulateBag(_lastWorld);
                return;
            }
            MoveOneRequested?.Invoke(src, index);
            return;
        }

        var stack = _lastWorld.Bag.Slot(index);
        if (stack == null) return;
        var def = _lastWorld.Catalog.Find(stack.Id);
        if (def == null) return;

        if (def.TryGet<FoodBehavior>(out _))
        {
            EatSlotRequested?.Invoke(index);
            return;
        }

        if (def.TryGet<BackpackBehavior>(out _))
        {
            EquipPackSlotRequested?.Invoke(index);
            return;
        }

        _heldSlot = index;
        PopulateBag(_lastWorld);
    }

    private void OnPackEquipSlotClicked()
    {
        if (_lastWorld == null) return;

        if (_heldSlot is int src)
        {
            _heldSlot = null;
            EquipPackSlotRequested?.Invoke(src);
            return;
        }

        if (_lastWorld.EquippedPackDef != null)
            UnequipPackRequested?.Invoke();
    }

    private void SyncBagTooltip()
    {
        if (_tooltip == null || _lastWorld == null) return;

        foreach (var btn in _hotbarButtons)
        {
            if (!btn.IsHoveredSlot) continue;
            ShowSlotTooltip(btn.SlotIndex);
            return;
        }

        foreach (var btn in _extraButtons)
        {
            if (!btn.IsHoveredSlot) continue;
            if (btn.SlotIndex >= _lastWorld.Bag.Capacity)
                _tooltip.ShowText(this, _lastWorld.Text.Prompts.BagExtraRow, _lastWorld.Text.Prompts.BagLockedHint);
            else
                ShowSlotTooltip(btn.SlotIndex);
            return;
        }

        if (_packEquipSlot.IsHoveredSlot)
        {
            var p = _lastWorld.Text.Prompts;
            if (_lastWorld.EquippedPackDef is { } pack)
                _tooltip.ShowItem(this, _lastWorld, pack, 1, p.HintUnequip);
            else
                _tooltip.ShowText(this, p.BagPackSlotEmpty, p.BagLockedHint);
            return;
        }

        _tooltip.ClearIfOwner(this);
    }

    private void ShowSlotTooltip(int index)
    {
        if (_tooltip == null || _lastWorld == null) return;
        var stack = _lastWorld.Bag.Slot(index);
        var def = stack == null ? null : _lastWorld.Catalog.Find(stack.Id);
        if (def != null && stack != null)
            _tooltip.ShowItem(this, _lastWorld, def, stack.Count);
        else
            _tooltip.ClearIfOwner(this);
    }

    private void BuildShopWindow()
    {
        _shopWindow = MakeCenteredWindow(540, 444);
        AddChild(_shopWindow);

        var col = new VBoxContainer();
        col.AddThemeConstantOverride("separation", 10);
        _shopWindow.AddChild(col);

        var header = new HBoxContainer();
        header.AddThemeConstantOverride("separation", 8);
        header.AddChild(new UiIcon(IconKind.Merchant, 26));
        _shopTitle = UiTheme.MakeLabel("", 21, UiTheme.Ink);
        _shopTitle.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        header.AddChild(_shopTitle);

        var goldBadge = new PanelContainer();
        goldBadge.AddThemeStyleboxOverride("panel", UiTheme.Pill(new Color("#FFF1CF"), new Color("#E0B861"), 1, 10, 4));
        var goldRow = new HBoxContainer();
        goldRow.AddThemeConstantOverride("separation", 5);
        goldRow.AddChild(new UiIcon(IconKind.Coin, 18));
        _shopGold = UiTheme.MakeLabel("", 16, UiTheme.Ink);
        goldRow.AddChild(_shopGold);
        goldBadge.AddChild(goldRow);
        header.AddChild(goldBadge);

        _shopClose = UiTheme.MakeButton("", primary: false, fontSize: 14);
        _shopClose.Pressed += () => Close();
        header.AddChild(_shopClose);
        col.AddChild(header);

        col.AddChild(MakeDivider());

        _shopBody = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        _shopBody.AddThemeConstantOverride("separation", 8);
        var shopScroll = new ScrollContainer
        {
            CustomMinimumSize = new Vector2(0, 326),
            SizeFlagsHorizontal = SizeFlags.ExpandFill,
            SizeFlagsVertical = SizeFlags.ExpandFill,
            HorizontalScrollMode = ScrollContainer.ScrollMode.Disabled,
        };
        shopScroll.AddChild(_shopBody);
        col.AddChild(shopScroll);
    }

    private void PopulateShop(SimWorld world)
    {
        var t = world.Text;
        var p = t.Prompts;
        _shopTitle.Text = p.ShopTitle;
        _shopGold.Text = string.Format(t.Gold, world.Gold);
        _shopClose.Text = $"{t.Close} [{p.KeyClose}]";

        foreach (var child in _shopBody.GetChildren()) child.QueueFree();

        _shopBody.AddChild(UiTheme.MakeLabel(p.ShopBuyHeader, 15, UiTheme.InkMuted));
        foreach (var def in world.Catalog.Items)
        {
            if (!def.TryGet<BuyableBehavior>(out var price)) continue;
            AddShopBuyRow(world, def, price.Price);
        }

        _shopBody.AddChild(UiTheme.MakeLabel(p.ShopSellHeader, 15, UiTheme.InkMuted));
        foreach (var def in world.Catalog.Items)
        {
            if (!def.TryGet<SellableBehavior>(out _)) continue;
            AddShopSellRow(world, def);
        }
    }

    private void AddShopBuyRow(SimWorld world, ItemDef def, int price)
    {
        var card = new PanelContainer();
        card.AddThemeStyleboxOverride("panel", UiTheme.Card(UiTheme.PaperWarm, UiTheme.Terracotta, 2, 12, 10, shadow: false));
        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 10);
        card.AddChild(row);
        row.AddChild(MakeIconBadge(ItemIcons.Resolve(def.Icon)));

        var info = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        info.AddThemeConstantOverride("separation", 2);
        var top = new HBoxContainer();
        top.AddThemeConstantOverride("separation", 8);
        top.AddChild(UiTheme.MakeLabel(def.Name, 17, UiTheme.Ink));
        top.AddChild(MakeCountPill(string.Format(world.Text.Prompts.OwnedCount, world.Count(def.Id))));
        info.AddChild(top);
        info.AddChild(UiTheme.MakeLabel(string.Join(" · ", ItemTooltipOverlay.DescribeBehaviors(world, def)), 13, UiTheme.InkMuted));
        row.AddChild(info);

        var canAfford = world.Gold >= price;
        var buyBtn = UiTheme.MakeButton($"{world.Text.BuySeed} · {string.Format(world.Text.Gold, price)}", primary: canAfford, fontSize: 15);
        buyBtn.Disabled = !canAfford;
        buyBtn.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        var itemId = def.Id;
        buyBtn.Pressed += () => BuyRequested?.Invoke(itemId);
        row.AddChild(buyBtn);
        _shopBody.AddChild(card);
    }

    private void AddShopSellRow(SimWorld world, ItemDef def)
    {
        var count = world.Count(def.Id);
        var price = world.SellPrice(def.Id);
        var name = def.Name;
        var icon = ItemIcons.Resolve(def.Icon);
        var card = new PanelContainer();
        card.AddThemeStyleboxOverride("panel", UiTheme.Card(UiTheme.PaperWarm, UiTheme.WoodBorder, 1, 12, 8, shadow: false));

        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 10);
        card.AddChild(row);
        row.AddChild(MakeIconBadge(icon, 36));

        var info = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        info.AddThemeConstantOverride("separation", 1);
        var top = new HBoxContainer();
        top.AddThemeConstantOverride("separation", 8);
        top.AddChild(UiTheme.MakeLabel(name, 16, UiTheme.Ink));
        top.AddChild(MakeCountPill(string.Format(world.Text.Prompts.OwnedCount, count)));
        info.AddChild(top);
        info.AddChild(UiTheme.MakeLabel(string.Format(world.Text.Prompts.UnitPrice, price), 13, UiTheme.InkMuted));
        row.AddChild(info);

        var sellOne = UiTheme.MakeButton(world.Text.SellOne, primary: false, fontSize: 14);
        var sellAll = UiTheme.MakeButton($"{world.Text.SellAll} (+{Math.Max(1, count) * price})", primary: count > 0, fontSize: 14);
        sellOne.Disabled = count < 1;
        sellAll.Disabled = count < 1;
        sellOne.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        sellAll.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        var itemId = def.Id;
        sellOne.Pressed += () => SellRequested?.Invoke(itemId, 1);
        sellAll.Pressed += () => SellRequested?.Invoke(itemId, Math.Max(1, count));
        row.AddChild(sellOne);
        row.AddChild(sellAll);

        _shopBody.AddChild(card);
    }

    private static PanelContainer MakeCenteredWindow(float width, float height)
    {
        var win = new PanelContainer
        {
            Visible = false,
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 0.5f,
            AnchorBottom = 0.5f,
            OffsetLeft = -width * 0.5f,
            OffsetRight = width * 0.5f,
            OffsetTop = -height * 0.5f,
            OffsetBottom = height * 0.5f,
            MouseFilter = MouseFilterEnum.Stop,
        };
        win.AddThemeStyleboxOverride("panel", UiTheme.Card(UiTheme.Paper, UiTheme.WoodBorder, 3, 20, 18, shadow: true));
        return win;
    }

    private static PanelContainer MakeIconBadge(IconKind kind, float boxSize = 42f)
    {
        var wrap = new PanelContainer
        {
            CustomMinimumSize = new Vector2(boxSize, boxSize),
            SizeFlagsVertical = SizeFlags.ShrinkCenter,
            MouseFilter = MouseFilterEnum.Ignore,
        };
        wrap.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.Paper, UiTheme.WoodBorder, 1, 6, 6, radius: 11));
        wrap.AddChild(new UiIcon(kind, boxSize - 12f));
        return wrap;
    }

    private static PanelContainer MakeCountPill(string text)
    {
        var pill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore, SizeFlagsVertical = SizeFlags.ShrinkCenter };
        pill.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.PaperRecessed, null, 0, 8, 2));
        pill.AddChild(UiTheme.MakeLabel(text, 13, UiTheme.InkMuted));
        return pill;
    }

    private static ColorRect MakeDivider() => new()
    {
        Color = new Color("#DECBB0"),
        CustomMinimumSize = new Vector2(0, 2),
        MouseFilter = MouseFilterEnum.Ignore,
    };
}
