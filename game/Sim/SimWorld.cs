using System.Text.Json;

namespace Fafagame.Sim;

public sealed partial class SimWorld
{
    public const int Width = 20;
    public const int Height = 16;
    public static readonly Cell FishingCell = new(10, 2);
    public static readonly Cell BoatCell = new(12, 3);
    public static readonly Cell TentCell = new(4, 6);
    public static readonly Cell[] Bushes = { new(6, 7), new(14, 7), new(10, 13) };

    private readonly Balance _balance;
    private readonly GameText _text;
    private readonly ItemCatalog _catalog;
    private readonly Inventory _inventory;
    private readonly Tile[,] _tiles = new Tile[Width, Height];
    private double _minuteFraction;

    public SimDebug Debug { get; }
    public int Day { get; private set; } = 1;
    public int TimeMinutes { get; private set; }
    public int Stamina { get; private set; }
    public int Gold { get; private set; }
    public int SelectedSlot { get; private set; }
    public bool OpeningSeen { get; private set; }
    public bool IntroSeen => OpeningSeen;
    public bool IsFishing { get; private set; }
    public Pose Pose { get; private set; }
    public int Revision { get; private set; }
    public RejectReason LastReject { get; private set; }
    public string? SavePath { get; set; }
    public int Hour => 6 + TimeMinutes / 60;
    public int Minute => TimeMinutes % 60;
    public bool MerchantPresent => _openingStay || (Day - 1) % 7 == 0;
    public ItemCatalog Catalog => _catalog;
    public Inventory Bag => _inventory;
    public int HotbarSlots => _inventory.HotbarSlots;
    public ItemStack? HeldStack => _inventory.Slot(SelectedSlot);
    public ItemDef? HeldDef => HeldStack == null ? null : _catalog.Find(HeldStack.Id);
    public string? EquippedPackId => _inventory.EquippedPack;
    public ItemDef? EquippedPackDef => string.IsNullOrEmpty(_inventory.EquippedPack) ? null : _catalog.Find(_inventory.EquippedPack);

    private SimWorld(Balance balance, GameText text, ItemCatalog catalog)
    {
        _balance = balance;
        _text = text;
        _catalog = catalog;
        _inventory = new Inventory(catalog.BaseSlots, catalog.HotbarSlots);
        Debug = new SimDebug(this);
        Stamina = balance.StaminaMax;
    }

    public static SimWorld CreateNew(string contentDir)
    {
        var world = new SimWorld(Balance.Load(contentDir), GameText.Load(contentDir), ItemCatalog.Load(contentDir));
        world.BindDialogues(DialogueBook.Load(contentDir));
        world.BuildMap();
        world.Pose = new Pose(10.5f, 5.5f, 0f);
        world._inventory.LoadStarting(world._catalog.Starting);
        return world;
    }

    public static SimWorld TryLoad(string savePath, string contentDir, out bool loadFailed)
    {
        try
        {
            var dto = JsonSerializer.Deserialize<SaveDto>(File.ReadAllText(savePath), JsonOptions.File)
                ?? throw new InvalidDataException("empty save");
            if (dto.Version is not (1 or 2 or 3 or 4)) throw new InvalidDataException("version");
            var world = CreateNew(contentDir);
            world.Day = dto.Day;
            world.TimeMinutes = dto.TimeMinutes;
            world.Stamina = dto.Stamina;
            world.Gold = dto.Gold;
            world.ReadQuest(dto);
            world.SelectedSlot = Math.Clamp(dto.SelectedSlot, 0, Math.Max(0, world.HotbarSlots - 1));
            world.Pose = new Pose(dto.PoseX, dto.PoseZ, dto.PoseYaw);
            world.RestoreInventory(dto);
            world.TryDeliverPendingRod();
            foreach (var tile in dto.Cells)
            {
                var cell = world._tiles[tile.X, tile.Y];
                cell.Tilled = tile.Tilled;
                cell.Watered = tile.Watered;
                cell.HasCrop = tile.HasCrop;
                cell.Growth = tile.Growth;
                cell.CropId = string.IsNullOrEmpty(tile.CropId) && tile.HasCrop ? "taro" : tile.CropId ?? "";
                cell.Fruit = tile.Fruit;
                cell.FruitReadyDay = tile.FruitReadyDay;
            }
            loadFailed = false;
            return world;
        }
        catch (Exception ex) when (ex is IOException or JsonException or InvalidDataException or KeyNotFoundException or ArgumentException)
        {
            loadFailed = true;
            return CreateNew(contentDir);
        }
    }

    public void SyncPose(Pose pose) => Pose = pose;

    public string Describe(RejectReason reason) =>
        reason == RejectReason.None ? "" : _text.Reasons.GetValueOrDefault(ReasonKey(reason), reason.ToString());

    public int Count(string item) => _inventory.Count(item);
    public int GrowthAt(Cell cell) => TileAt(cell).Growth;
    public bool IsTilled(Cell cell) => TileAt(cell).Tilled;
    public bool IsWatered(Cell cell) => TileAt(cell).Watered;
    public bool FruitReady(Cell cell) => TileAt(cell).Fruit;
    public bool HasCrop(Cell cell) => TileAt(cell).HasCrop;
    public Terrain TerrainAt(Cell cell) => InMap(cell) ? _tiles[cell.X, cell.Y].Terrain : Terrain.Tree;
    public bool IsWalkable(Cell cell)
    {
        if (!InMap(cell)) return false;
        if (MerchantPresent && cell == BoatCell) return false;
        var terrain = _tiles[cell.X, cell.Y].Terrain;
        return terrain is Terrain.Sand or Terrain.Clearing or Terrain.Soil or Terrain.Tent;
    }

    public int SellPrice(string item) =>
        _catalog.Find(item) is { } def && def.TryGet<SellableBehavior>(out var sell) ? sell.Price : 0;

    public int BuyPrice(string item) =>
        _catalog.Find(item) is { } def && def.TryGet<BuyableBehavior>(out var buy) ? buy.Price : 0;

    public int StaminaMax => _balance.StaminaMax;
    public int TaroGrowthDays => _catalog.RequireCrop("taro").GrowthDays;
    public CostTable Costs => _balance.StaminaCost;
    public int NextMerchantDay => MerchantPresent ? Day + 7 : Day + (7 - (Day - 1) % 7);
    public GameText Text => _text;

    public CommandResult SelectSlot(int index)
    {
        if (index < 0 || index >= _inventory.HotbarSlots) return Reject(RejectReason.BadCell);
        SelectedSlot = index;
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult ActivateBagSlot(int index)
    {
        if (index < 0 || index >= _inventory.Capacity) return Reject(RejectReason.BadCell);
        if (index < _inventory.HotbarSlots)
            return SelectSlot(index);
        _inventory.Swap(SelectedSlot, index);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult MoveSlot(int from, int to)
    {
        if (from < 0 || to < 0 || from >= _inventory.Capacity || to >= _inventory.Capacity)
            return Reject(RejectReason.BadCell);
        if (_inventory.MoveOrMerge(from, to, id => _catalog.Require(id).MaxStack))
            Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult MoveOneFromSlot(int from, int to)
    {
        if (from < 0 || to < 0 || from >= _inventory.Capacity || to >= _inventory.Capacity)
            return Reject(RejectReason.BadCell);
        if (_inventory.MoveOne(from, to, id => _catalog.Require(id).MaxStack))
            Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult QuickMoveSlot(int slot)
    {
        if (slot < 0 || slot >= _inventory.Capacity)
            return Reject(RejectReason.BadCell);
        if (_inventory.QuickMove(slot, id => _catalog.Require(id).MaxStack))
            Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult SortBag()
    {
        _inventory.Sort(ItemSortOrder, id => _catalog.Require(id).MaxStack);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Till(Cell cell)
    {
        if (!HoldingTool("till")) return Reject(RejectReason.BadCell);
        return Work(cell, Terrain.Soil, _balance.StaminaCost.Till, _balance.MinuteCost.Till, tile =>
        {
            if (tile.Tilled) return false;
            tile.Tilled = true;
            NoteFarm(FarmStep.Till);
            return true;
        });
    }

    public CommandResult Plant(Cell cell)
    {
        if (!TrySelectedSeed(out var seed)) return Reject(RejectReason.MissingSeed);
        return Work(cell, Terrain.Soil, _balance.StaminaCost.Plant, _balance.MinuteCost.Plant, tile =>
        {
            if (!tile.Tilled || tile.HasCrop) return false;
            if (!_inventory.TryRemoveFromSlot(SelectedSlot, 1))
            {
                LastReject = RejectReason.MissingSeed;
                return false;
            }
            tile.HasCrop = true;
            tile.CropId = seed.Crop;
            tile.Growth = 0;
            NoteFarm(FarmStep.Plant);
            return true;
        });
    }

    public CommandResult Water(Cell cell)
    {
        if (!HoldingTool("water")) return Reject(RejectReason.BadCell);
        return Work(cell, Terrain.Soil, _balance.StaminaCost.Water, _balance.MinuteCost.Water, tile =>
        {
            if (!tile.Tilled || tile.Watered) return false;
            tile.Watered = true;
            NoteFarm(FarmStep.Water);
            return true;
        });
    }

    public CommandResult Harvest(Cell cell) => Work(cell, Terrain.Soil, _balance.StaminaCost.Harvest, _balance.MinuteCost.Harvest, tile =>
    {
        if (!tile.HasCrop)
        {
            LastReject = RejectReason.NoCrop;
            return false;
        }
        var crop = _catalog.FindCrop(string.IsNullOrEmpty(tile.CropId) ? "taro" : tile.CropId);
        if (crop == null)
        {
            LastReject = RejectReason.NoCrop;
            return false;
        }
        if (tile.Growth < crop.GrowthDays)
        {
            LastReject = RejectReason.NotMature;
            return false;
        }
        if (!CanGive(crop.Produce, 1))
        {
            LastReject = RejectReason.InventoryFull;
            return false;
        }
        tile.HasCrop = false;
        tile.Growth = 0;
        tile.CropId = "";
        tile.Watered = false;
        Give(crop.Produce, 1);
        return true;
    });

    public CommandResult Forage(Cell cell) => Work(cell, Terrain.Bush, _balance.StaminaCost.Forage, _balance.MinuteCost.Forage, tile =>
    {
        if (!tile.Fruit) return false;
        if (!CanGive(_catalog.BushProduce, 1))
        {
            LastReject = RejectReason.InventoryFull;
            return false;
        }
        tile.Fruit = false;
        tile.FruitReadyDay = Day + _balance.FruitRegrowDays;
        Give(_catalog.BushProduce, 1);
        return true;
    });

    public CommandResult BeginFishing(Cell cell)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!HoldingTool("fish")) return Reject(RejectReason.BadCell);
        if (!Prepare(cell, Terrain.Fishing, out var spent)) return spent;
        if (!Spend(_balance.StaminaCost.Fish, _balance.MinuteCost.Fish))
            return Reject(LastReject);
        IsFishing = true;
        Touch();
        if (Stamina == 0)
        {
            IsFishing = false;
            return FinishFaint();
        }
        if (TimeMinutes >= _balance.DayMinutes)
        {
            IsFishing = false;
            CommitMorning();
            return Done(RejectReason.DayEnded, false);
        }
        return Done(RejectReason.None, true);
    }

    public CommandResult ResolveFishing(bool hooked)
    {
        if (!IsFishing) return Reject(RejectReason.BadCell);
        IsFishing = false;
        if (hooked && !Give(_catalog.FishProduce, 1))
            return Reject(RejectReason.InventoryFull);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult EatSlot(int slot)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        var stack = _inventory.Slot(slot);
        if (stack == null) return Reject(RejectReason.MissingItem);
        var def = _catalog.Find(stack.Id);
        if (def == null || !def.TryGet<FoodBehavior>(out var food) || food.Heal <= 0)
            return Reject(RejectReason.MissingItem);
        _inventory.TryRemoveFromSlot(slot, 1);
        Stamina = Math.Min(_balance.StaminaMax, Stamina + food.Heal);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Sleep()
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!_indoors) return Reject(RejectReason.BadCell);
        return CommitMorning() ? Done(RejectReason.None, true) : Reject(RejectReason.SaveFailed);
    }

    public CommandResult EnterTent()
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (_indoors || PlayerCell != TentCell) return Reject(RejectReason.BadCell);
        _indoors = true;
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult ExitTent()
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!_indoors) return Reject(RejectReason.BadCell);
        _indoors = false;
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Buy(string itemId, int count)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!MerchantPresent || !InReach(BoatCell)) return Reject(MerchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
        var def = _catalog.Find(itemId);
        if (def == null || !def.TryGet<BuyableBehavior>(out var price) || count < 1) return Reject(RejectReason.BadCell);
        if (itemId == "axe" && !AxeOffered) return Reject(RejectReason.BadCell);
        var cost = price.Price * count;
        if (Gold < cost) return Reject(RejectReason.NotEnoughGold);
        if (!CanGive(itemId, count)) return Reject(RejectReason.InventoryFull);
        Gold -= cost;
        Give(itemId, count);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Sell(string itemId, int count)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!MerchantPresent || !InReach(BoatCell)) return Reject(MerchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
        var price = SellPrice(itemId);
        if (price == 0 || count < 1 || Count(itemId) < count) return Reject(RejectReason.MissingItem);
        _inventory.TryRemove(itemId, count);
        Gold += price * count;
        Touch();
        return Done(RejectReason.None, true);
    }

    public bool EquipPack(string itemId)
    {
        for (var i = 0; i < _inventory.Capacity; i++)
        {
            if (_inventory.Slot(i)?.Id == itemId)
                return EquipPackSlot(i).Ok;
        }
        return false;
    }

    public CommandResult EquipPackSlot(int slot)
    {
        var stack = _inventory.Slot(slot);
        if (stack == null) return Reject(RejectReason.MissingItem);
        var def = _catalog.Find(stack.Id);
        if (def == null || !def.TryGet<BackpackBehavior>(out var pack)) return Reject(RejectReason.BadCell);
        var nextCapacity = Math.Max(_inventory.BaseSlots, pack.Slots);
        if (nextCapacity < _inventory.Capacity && !_inventory.CanShrinkTo(nextCapacity))
            return Reject(RejectReason.InventoryFull);

        var previous = _inventory.EquippedPack;
        _inventory.TryRemoveFromSlot(slot, 1);
        _inventory.Resize(nextCapacity, def.Id);
        if (!string.IsNullOrEmpty(previous))
        {
            if (_inventory.Slot(slot) == null && slot < _inventory.Capacity)
                _inventory.TryAdd(previous, 1, _catalog.Require(previous).MaxStack);
            else
                Give(previous, 1);
        }
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult UnequipPack()
    {
        var previous = _inventory.EquippedPack;
        if (string.IsNullOrEmpty(previous)) return Reject(RejectReason.MissingItem);
        if (!_inventory.CanShrinkTo(_inventory.BaseSlots))
            return Reject(RejectReason.InventoryFull);
        if (!_inventory.HasEmptyInRange(0, _inventory.BaseSlots))
            return Reject(RejectReason.InventoryFull);

        _inventory.Resize(_inventory.BaseSlots, null);
        Give(previous, 1);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Talk(Cell cell)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (cell != BoatCell || !InReach(cell)) return Reject(RejectReason.BadCell);
        if (!MerchantPresent) return Reject(RejectReason.MerchantAbsent);
        var talk = SelectMerchantTalk();
        Touch();
        LastReject = RejectReason.None;
        return CommandResult.Success(talk.Lines).WithTalk(talk.Id, talk.Id == ShopDialogueId);
    }

    public CommandResult AdvanceClock(double realSeconds)
    {
        if (realSeconds <= 0) return Done(RejectReason.None, true);
        _minuteFraction += realSeconds * _balance.MinutesPerRealSecond;
        var whole = (int)_minuteFraction;
        _minuteFraction -= whole;
        if (whole <= 0) return Done(RejectReason.None, true);
        TimeMinutes += whole;
        if (TimeMinutes >= _balance.DayMinutes)
        {
            IsFishing = false;
            return CommitMorning() ? Done(RejectReason.DayEnded, true) : Reject(RejectReason.SaveFailed);
        }
        return Done(RejectReason.None, true);
    }

    public CommandResult Save(string path)
    {
        try
        {
            WriteSave(path, Capture());
            return Done(RejectReason.None, true);
        }
        catch (IOException)
        {
            return Reject(RejectReason.SaveFailed);
        }
    }

    private CommandResult Work(Cell cell, Terrain terrain, int stamina, int minutes, Func<Tile, bool> effect)
    {
        if (!Prepare(cell, terrain, out var failed)) return failed;
        if (Stamina < stamina) return Reject(RejectReason.NotEnoughStamina);
        var tile = _tiles[cell.X, cell.Y];
        var rejectBefore = LastReject;
        if (!effect(tile))
        {
            if (LastReject == rejectBefore) LastReject = RejectReason.BadCell;
            return CommandResult.Fail(LastReject);
        }
        Stamina -= stamina;
        TimeMinutes += minutes;
        Touch();
        if (Stamina == 0)
            return FinishFaint();
        if (TimeMinutes >= _balance.DayMinutes)
            return CommitMorning() ? Done(RejectReason.DayEnded, true) : Reject(RejectReason.SaveFailed);
        return Done(RejectReason.None, true);
    }

    private bool Prepare(Cell cell, Terrain terrain, out CommandResult failed)
    {
        failed = CommandResult.Success();
        if (IsFishing)
        {
            failed = Reject(RejectReason.AlreadyFishing);
            return false;
        }
        if (TimeMinutes >= _balance.DayMinutes)
        {
            CommitMorning();
            failed = Reject(RejectReason.DayEnded);
            return false;
        }
        if (!InMap(cell) || !InReach(cell) || _tiles[cell.X, cell.Y].Terrain != terrain)
        {
            failed = Reject(RejectReason.BadCell);
            return false;
        }
        return true;
    }

    private bool Spend(int stamina, int minutes)
    {
        if (Stamina < stamina)
        {
            LastReject = RejectReason.NotEnoughStamina;
            return false;
        }
        Stamina -= stamina;
        TimeMinutes += minutes;
        return true;
    }

    private bool CommitMorning()
    {
        var next = Capture();
        if (_restTold) next.OpeningStay = false;
        next.Indoors = true;
        next.Day += 1;
        NormalizeMorningRod(next);
        next.TimeMinutes = 0;
        next.Stamina = _balance.StaminaMax;
        foreach (var tile in next.Cells)
        {
            var terrain = _tiles[tile.X, tile.Y].Terrain;
            if (terrain == Terrain.Soil && tile.HasCrop && tile.Watered && tile.Growth < GrowthLimit(tile.CropId))
                tile.Growth += 1;
            tile.Watered = false;
            if (terrain == Terrain.Bush && !tile.Fruit && next.Day >= tile.FruitReadyDay)
                tile.Fruit = true;
        }
        if (!string.IsNullOrEmpty(SavePath))
        {
            try { WriteSave(SavePath, next); }
            catch (IOException) { return false; }
        }
        Apply(next);
        _minuteFraction = 0;
        Touch();
        return true;
    }

    private SaveDto Capture()
    {
        var dto = new SaveDto
        {
            Version = 4,
            Day = Day,
            TimeMinutes = TimeMinutes,
            Stamina = Stamina,
            Gold = Gold,
            SelectedSlot = SelectedSlot,
            EquippedPack = _inventory.EquippedPack,
            PoseX = Pose.X,
            PoseZ = Pose.Z,
            PoseYaw = Pose.Yaw,
            Slots = _inventory.Capture(),
        };
        WriteQuest(dto);
        for (var x = 0; x < Width; x++)
            for (var y = 0; y < Height; y++)
            {
                var tile = _tiles[x, y];
                if (tile.Terrain is not (Terrain.Soil or Terrain.Bush)) continue;
                dto.Cells.Add(new SaveTile
                {
                    X = x,
                    Y = y,
                    Tilled = tile.Tilled,
                    Watered = tile.Watered,
                    HasCrop = tile.HasCrop,
                    Growth = tile.Growth,
                    CropId = tile.CropId,
                    Fruit = tile.Fruit,
                    FruitReadyDay = tile.FruitReadyDay,
                });
            }
        return dto;
    }

    private void Apply(SaveDto dto)
    {
        Day = dto.Day;
        TimeMinutes = dto.TimeMinutes;
        Stamina = dto.Stamina;
        Gold = dto.Gold;
        ApplyQuest(dto);
        IsFishing = false;
        foreach (var tile in dto.Cells)
        {
            var cell = _tiles[tile.X, tile.Y];
            cell.Tilled = tile.Tilled;
            cell.Watered = tile.Watered;
            cell.HasCrop = tile.HasCrop;
            cell.Growth = tile.Growth;
            cell.CropId = string.IsNullOrEmpty(tile.CropId) && tile.HasCrop ? "taro" : tile.CropId ?? "";
            cell.Fruit = tile.Fruit;
            cell.FruitReadyDay = tile.FruitReadyDay;
        }
    }

    private static void WriteSave(string path, SaveDto dto)
    {
        var directory = Path.GetDirectoryName(path);
        if (!string.IsNullOrEmpty(directory)) Directory.CreateDirectory(directory);
        var temp = path + ".tmp";
        File.WriteAllText(temp, JsonSerializer.Serialize(dto, JsonOptions.File));
        File.Move(temp, path, overwrite: true);
    }

    private void BuildMap()
    {
        for (var x = 0; x < Width; x++)
            for (var y = 0; y < Height; y++)
            {
                var terrain = Terrain.Tree;
                if (x is >= 1 and <= 18 && y is >= 0 and <= 2) terrain = Terrain.Water;
                if (x is >= 1 and <= 18 && y is >= 3 and <= 4) terrain = Terrain.Sand;
                if (x is >= 4 and <= 14 && y is >= 5 and <= 13) terrain = Terrain.Clearing;
                if (x is >= 8 and <= 11 && y is >= 8 and <= 11) terrain = Terrain.Soil;
                _tiles[x, y] = new Tile { Terrain = terrain, Fruit = false, FruitReadyDay = 1 };
            }
        _tiles[TentCell.X, TentCell.Y].Terrain = Terrain.Tent;
        _tiles[FishingCell.X, FishingCell.Y].Terrain = Terrain.Fishing;
        foreach (var bush in Bushes)
        {
            var tile = _tiles[bush.X, bush.Y];
            tile.Terrain = Terrain.Bush;
            tile.Fruit = true;
            tile.FruitReadyDay = 1;
        }
    }

    private CommandResult Reject(RejectReason reason)
    {
        LastReject = reason;
        return CommandResult.Fail(reason);
    }

    private CommandResult Done(RejectReason reason, bool ok)
    {
        LastReject = reason;
        return ok ? CommandResult.Success() : CommandResult.Fail(reason);
    }

    private int ItemSortOrder(string id)
    {
        var def = _catalog.Find(id);
        if (def == null) return 99;
        if (def.TryGet<ToolBehavior>(out _)) return 0;
        if (def.TryGet<WeaponBehavior>(out _)) return 1;
        if (def.TryGet<SeedBehavior>(out _)) return 2;
        if (def.TryGet<FoodBehavior>(out _)) return 3;
        if (def.TryGet<BackpackBehavior>(out _)) return 4;
        if (def.TryGet<SellableBehavior>(out _)) return 5;
        return 6;
    }

    private bool HoldingTool(string action)
    {
        var stack = _inventory.Slot(SelectedSlot);
        if (stack == null) return false;
        var def = _catalog.Find(stack.Id);
        return def != null && def.TryGet<ToolBehavior>(out var tool) && tool.Action == action;
    }

    private bool TrySelectedSeed(out SeedBehavior seed)
    {
        seed = null!;
        var stack = _inventory.Slot(SelectedSlot);
        if (stack == null) return false;
        var def = _catalog.Find(stack.Id);
        return def != null && def.TryGet(out seed);
    }

    private int GrowthLimit(string? cropId)
    {
        var crop = _catalog.FindCrop(string.IsNullOrEmpty(cropId) ? "taro" : cropId);
        return crop?.GrowthDays ?? TaroGrowthDays;
    }

    private bool CanGive(string itemId, int count)
    {
        var def = _catalog.Find(itemId);
        if (def == null || !_inventory.CanAdd(itemId, count, def.MaxStack)) return false;
        return !WouldUseReservedRodSlot(itemId, count, def.MaxStack);
    }

    private bool WouldUseReservedRodSlot(string itemId, int count, int maxStack)
    {
        if (_rod == RodGiftState.Delivered || itemId == "fishing_rod") return false;
        var room = 0;
        for (var i = 0; i < _inventory.Capacity; i++)
        {
            var slot = _inventory.Slot(i);
            if (slot != null && slot.Id == itemId)
                room += Math.Max(0, maxStack - slot.Count);
        }

        var remaining = count - room;
        if (remaining <= 0) return false;
        var slotsNeeded = (remaining + maxStack - 1) / maxStack;
        var empty = 0;
        for (var i = 0; i < _inventory.Capacity; i++)
            if (_inventory.Slot(i) == null)
                empty++;
        return empty - slotsNeeded < 1;
    }

    private bool Give(string itemId, int count)
    {
        var def = _catalog.Require(itemId);
        if (!CanGive(itemId, count)) return false;
        return _inventory.TryAdd(itemId, count, def.MaxStack);
    }

    private void RestoreInventory(SaveDto dto)
    {
        if (dto.Version >= 2)
        {
            var capacity = _inventory.BaseSlots;
            if (!string.IsNullOrEmpty(dto.EquippedPack) && _catalog.Find(dto.EquippedPack) is { } pack && pack.TryGet<BackpackBehavior>(out var bonus))
                capacity = Math.Max(capacity, bonus.Slots);
            _inventory.Load(dto.Slots, dto.EquippedPack, capacity);
            return;
        }

        foreach (var pair in dto.Inventory)
        {
            var id = pair.Key switch
            {
                "Fruit" => "fruit",
                "Fish" => "fish",
                "TaroSeed" => "taro_seed",
                "Taro" => "taro",
                _ => pair.Key,
            };
            if (_catalog.Find(id) is not { } def) continue;
            _inventory.TryRemove(id, _inventory.Count(id));
            _inventory.TryAdd(id, pair.Value, def.MaxStack);
        }
    }

    private Cell PlayerCell => new((int)Math.Floor(Pose.X), (int)Math.Floor(Pose.Z));

    private bool InReach(Cell cell)
    {
        var player = PlayerCell;
        return Math.Max(Math.Abs(cell.X - player.X), Math.Abs(cell.Y - player.Y)) <= 1;
    }

    private static bool InMap(Cell cell) => cell.X is >= 0 and < Width && cell.Y is >= 0 and < Height;
    private Tile TileAt(Cell cell) => InMap(cell) ? _tiles[cell.X, cell.Y] : new Tile { Terrain = Terrain.Tree };

    private void Touch()
    {
        Revision++;
        TryDeliverPendingRod();
    }

    private static string ReasonKey(RejectReason reason) => reason switch
    {
        RejectReason.NotEnoughStamina => "notEnoughStamina",
        RejectReason.BadCell => "badCell",
        RejectReason.MissingSeed => "missingSeed",
        RejectReason.NoCrop => "noCrop",
        RejectReason.NotMature => "notMature",
        RejectReason.MerchantAbsent => "merchantAbsent",
        RejectReason.NotEnoughGold => "notEnoughGold",
        RejectReason.MissingItem => "missingItem",
        RejectReason.InventoryFull => "inventoryFull",
        RejectReason.AlreadyFishing => "alreadyFishing",
        RejectReason.DayEnded => "dayEnded",
        RejectReason.SaveFailed => "saveFailed",
        _ => "",
    };

    internal void DebugSetStamina(int value) => Stamina = Math.Clamp(value, 0, _balance.StaminaMax);
    internal void DebugAddGold(int delta) => Gold = Math.Max(0, Gold + delta);
    internal bool DebugGive(string item, int count)
    {
        if (count <= 0) return false;
        if (!Give(item, count))
        {
            LastReject = RejectReason.InventoryFull;
            return false;
        }
        Touch();
        return true;
    }

    internal bool DebugEquipPack(string item) => EquipPack(item);
    internal void DebugFill() { Stamina = _balance.StaminaMax; Touch(); }
    internal void DebugAddHours(int hours)
    {
        TimeMinutes += hours * 60;
        if (TimeMinutes >= _balance.DayMinutes) CommitMorning();
        else Touch();
    }
    internal void DebugJump()
    {
        Day = MerchantPresent ? Day + 7 : Day + (7 - (Day - 1) % 7);
        TimeMinutes = 0;
        _minuteFraction = 0;
        Touch();
    }
    internal CommandResult DebugSleep() => CommitMorning() ? Done(RejectReason.None, true) : Reject(RejectReason.SaveFailed);
    internal void DebugWaterAll()
    {
        foreach (var tile in _tiles) if (tile.Tilled) tile.Watered = true;
        Touch();
    }
    internal void DebugGrow()
    {
        foreach (var tile in _tiles)
            if (tile.HasCrop && tile.Growth < GrowthLimit(tile.CropId)) tile.Growth += 1;
        Touch();
    }
}

public enum Terrain
{
    Water,
    Sand,
    Clearing,
    Tree,
    Bush,
    Soil,
    Tent,
    Fishing,
}

public sealed class Tile
{
    public Terrain Terrain { get; set; }
    public bool Tilled { get; set; }
    public bool Watered { get; set; }
    public bool HasCrop { get; set; }
    public int Growth { get; set; }
    public string CropId { get; set; } = "";
    public bool Fruit { get; set; }
    public int FruitReadyDay { get; set; }
}

public sealed class SimDebug
{
    private readonly SimWorld _world;
    internal SimDebug(SimWorld world) => _world = world;
    public void SetStamina(int value) => _world.DebugSetStamina(value);
    public void AddGold(int delta) => _world.DebugAddGold(delta);
    public bool GiveItem(string item, int count) => _world.DebugGive(item, count);
    public bool EquipPack(string item) => _world.DebugEquipPack(item);
    public void FillStamina() => _world.DebugFill();
    public void AddHours(int hours) => _world.DebugAddHours(hours);
    public void JumpToNextMerchantDay() => _world.DebugJump();
    public CommandResult SleepNow() => _world.DebugSleep();
    public void WaterAll() => _world.DebugWaterAll();
    public void GrowAllCrops() => _world.DebugGrow();
    public void SetOpeningSeen(bool value) => _world.DebugSetOpeningSeen(value);
    public void SetQuestTill(bool value) => _world.DebugSetQuestTill(value);
    public void SetQuestPlant(bool value) => _world.DebugSetQuestPlant(value);
    public void SetQuestWater(bool value) => _world.DebugSetQuestWater(value);
    public void SetQuestDone(bool value) => _world.DebugSetQuestDone(value);
    public void SetRodGift(RodGiftState state) => _world.DebugSetRodGift(state);
    public void ReplayOpening() => _world.DebugReplayOpening();
    public void CompleteQuest() => _world.DebugCompleteQuest();
    public void ResetQuest() => _world.DebugResetQuest();
    public void PresetAxeShop() => _world.DebugPresetAxeShop();
    public void SetRestTold(bool value) => _world.DebugSetRestTold(value);
    public void SetFaintHintSeen(bool value) => _world.DebugSetFaintHintSeen(value);
    public void SetOpeningStay(bool value) => _world.DebugSetOpeningStay(value);
    public void SetIndoors(bool value) => _world.DebugSetIndoors(value);
}

public sealed class SaveDto
{
    public int Version { get; set; }
    public int Day { get; set; }
    public int TimeMinutes { get; set; }
    public int Stamina { get; set; }
    public int Gold { get; set; }
    public bool IntroSeen { get; set; }
    public bool OpeningSeen { get; set; }
    public bool QuestTill { get; set; }
    public bool QuestPlant { get; set; }
    public bool QuestWater { get; set; }
    public bool QuestDone { get; set; }
    public string RodGift { get; set; } = "";
    public bool RestTold { get; set; }
    public bool OpeningStay { get; set; }
    public bool FaintHintSeen { get; set; }
    public bool Indoors { get; set; }
    public int SelectedSlot { get; set; }
    public string? EquippedPack { get; set; }
    public float PoseX { get; set; }
    public float PoseZ { get; set; }
    public float PoseYaw { get; set; }
    public Dictionary<string, int> Inventory { get; set; } = new();
    public List<SaveSlot?> Slots { get; set; } = new();
    public List<SaveTile> Cells { get; set; } = new();
}

public sealed class SaveTile
{
    public int X { get; set; }
    public int Y { get; set; }
    public bool Tilled { get; set; }
    public bool Watered { get; set; }
    public bool HasCrop { get; set; }
    public int Growth { get; set; }
    public string? CropId { get; set; }
    public bool Fruit { get; set; }
    public int FruitReadyDay { get; set; }
}
