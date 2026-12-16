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
    public event Action<string>? BuyRequested;
    public event Action<string, int>? SellRequested;
    public event Action<int>? EatSlotRequested;
    public event Action<int>? SlotActivated;

    private ColorRect _backdrop = null!;
    private PanelContainer _bagWindow = null!;
    private Label _bagTitle = null!;
    private Button _bagClose = null!;
    private VBoxContainer _bagList = null!;
    private PanelContainer _shopWindow = null!;
    private Label _shopTitle = null!;
    private Label _shopGold = null!;
    private Button _shopClose = null!;
    private VBoxContainer _shopBody = null!;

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
            Color = new Color(0.14f, 0.09f, 0.07f, 0.42f),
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
        _bagWindow.Visible = false;
        _shopWindow.Visible = false;
        Visible = false;
        return true;
    }

    private void Open(ModalKind kind, SimWorld world)
    {
        Active = kind;
        Visible = true;
        _bagWindow.Visible = kind == ModalKind.Bag;
        _shopWindow.Visible = kind == ModalKind.Shop;

        if (kind == ModalKind.Bag)
            PopulateBag(world);
        else if (kind == ModalKind.Shop)
            PopulateShop(world);
    }

    private void BuildBagWindow()
    {
        _bagWindow = MakeCenteredWindow(520, 560);
        AddChild(_bagWindow);

        var col = new VBoxContainer();
        col.AddThemeConstantOverride("separation", 12);
        _bagWindow.AddChild(col);

        var header = new HBoxContainer();
        header.AddThemeConstantOverride("separation", 8);
        header.AddChild(new UiIcon(IconKind.Bag, 24));
        _bagTitle = UiTheme.MakeLabel("", 21, UiTheme.Ink);
        _bagTitle.SizeFlagsHorizontal = SizeFlags.ExpandFill;
        header.AddChild(_bagTitle);
        _bagClose = UiTheme.MakeButton("", primary: false, fontSize: 14);
        _bagClose.Pressed += () => Close();
        header.AddChild(_bagClose);
        col.AddChild(header);

        col.AddChild(MakeDivider());

        _bagList = new VBoxContainer();
        _bagList.AddThemeConstantOverride("separation", 8);
        var bagScroll = new ScrollContainer { CustomMinimumSize = new Vector2(0, 420) };
        bagScroll.AddChild(_bagList);
        col.AddChild(bagScroll);
    }

    private void BuildShopWindow()
    {
        _shopWindow = MakeCenteredWindow(560, 560);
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

        _shopBody = new VBoxContainer();
        _shopBody.AddThemeConstantOverride("separation", 8);
        var shopScroll = new ScrollContainer { CustomMinimumSize = new Vector2(0, 420) };
        shopScroll.AddChild(_shopBody);
        col.AddChild(shopScroll);
    }

    private void PopulateBag(SimWorld world)
    {
        var t = world.Text;
        var p = t.Prompts;
        _bagTitle.Text = p.BagTitle;
        _bagClose.Text = $"{t.Close} [{p.KeyClose}]";

        foreach (var child in _bagList.GetChildren()) child.QueueFree();

        for (var i = 0; i < world.Bag.Capacity; i++)
            AddBagSlot(world, i);
    }

    private void AddBagSlot(SimWorld world, int index)
    {
        var stack = world.Bag.Slot(index);
        var def = stack == null ? null : world.Catalog.Find(stack.Id);
        var card = new PanelContainer();
        card.AddThemeStyleboxOverride("panel", UiTheme.Card(UiTheme.PaperWarm, UiTheme.WoodBorder, 1, 12, 10, shadow: false));

        var row = new HBoxContainer();
        row.AddThemeConstantOverride("separation", 10);
        card.AddChild(row);

        var icon = def == null ? IconKind.Bag : ItemIcons.Resolve(def.Icon);
        row.AddChild(MakeIconBadge(icon));

        var info = new VBoxContainer { SizeFlagsHorizontal = SizeFlags.ExpandFill };
        info.AddThemeConstantOverride("separation", 2);
        var top = new HBoxContainer();
        top.AddThemeConstantOverride("separation", 8);
        var name = def == null ? "空格" : def.Name;
        if (index == world.SelectedSlot) name += " · 手持";
        else if (index >= world.HotbarSlots) name += " · 包内";
        top.AddChild(UiTheme.MakeLabel(name, 17, UiTheme.Ink));
        if (stack != null)
            top.AddChild(MakeCountPill(string.Format(world.Text.Prompts.OwnedCount, stack.Count)));
        info.AddChild(top);
        info.AddChild(UiTheme.MakeLabel(def == null ? "" : DescribeItem(world, def), 13, UiTheme.InkMuted));
        row.AddChild(info);

        var slotIndex = index;
        var use = UiTheme.MakeButton(index < world.HotbarSlots ? "拿上" : "换到手上", primary: stack != null, fontSize: 14);
        use.Disabled = stack == null && index >= world.HotbarSlots;
        use.SizeFlagsVertical = SizeFlags.ShrinkCenter;
        use.Pressed += () => SlotActivated?.Invoke(slotIndex);
        row.AddChild(use);

        if (def != null && def.TryGet<FoodBehavior>(out _))
        {
            var eat = UiTheme.MakeButton(world.Text.Eat, primary: true, fontSize: 15);
            eat.SizeFlagsVertical = SizeFlags.ShrinkCenter;
            eat.Pressed += () => EatSlotRequested?.Invoke(slotIndex);
            row.AddChild(eat);
        }

        _bagList.AddChild(card);
    }

    private static string DescribeItem(SimWorld world, ItemDef def)
    {
        var p = world.Text.Prompts;
        var parts = new List<string>();
        if (def.TryGet<FoodBehavior>(out var food))
            parts.Add(string.Format(p.BehaviorFood, food.Heal));
        if (def.TryGet<SellableBehavior>(out var sell))
            parts.Add(string.Format(p.BehaviorSell, sell.Price));
        if (def.TryGet<SeedBehavior>(out var seed) && world.Catalog.FindCrop(seed.Crop) is { } crop)
            parts.Add(string.Format(p.BehaviorSeed, crop.GrowthDays));
        if (def.TryGet<ToolBehavior>(out _))
            parts.Add(p.BehaviorTool);
        if (def.TryGet<WeaponBehavior>(out var weapon))
            parts.Add(string.Format(p.BehaviorWeapon, weapon.Damage));
        if (def.TryGet<BackpackBehavior>(out var pack))
            parts.Add(string.Format(p.BehaviorPack, pack.Slots));
        return string.Join(" · ", parts);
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
        info.AddChild(UiTheme.MakeLabel(DescribeItem(world, def), 13, UiTheme.InkMuted));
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
