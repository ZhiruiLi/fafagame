using System.Text.Json;

namespace Fafagame.Sim;

public sealed class SimWorld
{
    public const int Width = 20;
    public const int Height = 16;
    public static readonly Cell FishingCell = new(10, 2);
    public static readonly Cell BoatCell = new(12, 3);
    public static readonly Cell TentCell = new(4, 6);
    public static readonly Cell[] Bushes = { new(6, 7), new(14, 7), new(10, 13) };

    private readonly Balance _balance;
    private readonly GameText _text;
    private readonly Tile[,] _tiles = new Tile[Width, Height];
    private readonly Dictionary<ItemId, int> _items = new();
    private double _minuteFraction;

    public SimDebug Debug { get; }
    public int Day { get; private set; } = 1;
    public int TimeMinutes { get; private set; }
    public int Stamina { get; private set; }
    public int Gold { get; private set; }
    public bool IntroSeen { get; private set; }
    public bool IsFishing { get; private set; }
    public Pose Pose { get; private set; }
    public int Revision { get; private set; }
    public RejectReason LastReject { get; private set; }
    public string? SavePath { get; set; }
    public int Hour => 6 + TimeMinutes / 60;
    public int Minute => TimeMinutes % 60;
    public bool MerchantPresent => (Day - 1) % 7 == 0;
    public IReadOnlyDictionary<ItemId, int> Items => _items;

    private SimWorld(Balance balance, GameText text)
    {
        _balance = balance;
        _text = text;
        Debug = new SimDebug(this);
        Stamina = balance.StaminaMax;
    }

    public static SimWorld CreateNew(string contentDir)
    {
        var world = new SimWorld(Balance.Load(contentDir), GameText.Load(contentDir));
        world.BuildMap();
        world.Pose = new Pose(10.5f, 5.5f, 0f);
        world._items[ItemId.TaroSeed] = world._balance.StartingSeeds;
        return world;
    }

    public static SimWorld TryLoad(string savePath, string contentDir, out bool loadFailed)
    {
        try
        {
            var dto = JsonSerializer.Deserialize<SaveDto>(File.ReadAllText(savePath), JsonOptions.File)
                ?? throw new InvalidDataException("empty save");
            if (dto.Version != 1) throw new InvalidDataException("version");
            var world = CreateNew(contentDir);
            world.Day = dto.Day;
            world.TimeMinutes = dto.TimeMinutes;
            world.Stamina = dto.Stamina;
            world.Gold = dto.Gold;
            world.IntroSeen = dto.IntroSeen;
            world.Pose = new Pose(dto.PoseX, dto.PoseZ, dto.PoseYaw);
            world._items.Clear();
            foreach (var pair in dto.Inventory)
                world._items[Enum.Parse<ItemId>(pair.Key)] = pair.Value;
            foreach (var tile in dto.Cells)
            {
                var cell = world._tiles[tile.X, tile.Y];
                cell.Tilled = tile.Tilled;
                cell.Watered = tile.Watered;
                cell.HasCrop = tile.HasCrop;
                cell.Growth = tile.Growth;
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

    public int Count(ItemId item) => _items.GetValueOrDefault(item);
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

    public int SellPrice(ItemId item) => item switch
    {
        ItemId.Fruit => _balance.Sell.Fruit,
        ItemId.Fish => _balance.Sell.Fish,
        ItemId.Taro => _balance.Sell.Taro,
        _ => 0,
    };

    public int SeedPrice => _balance.SeedPrice;
    public int StaminaMax => _balance.StaminaMax;
    public int TaroGrowthDays => _balance.TaroGrowthDays;
    public int FruitHeal => _balance.FruitHeal;
    public int FishHeal => _balance.FishHeal;
    public CostTable Costs => _balance.StaminaCost;
    public int NextMerchantDay => MerchantPresent ? Day + 7 : Day + (7 - (Day - 1) % 7);
    public GameText Text => _text;

    public CommandResult Till(Cell cell) => Work(cell, Terrain.Soil, _balance.StaminaCost.Till, _balance.MinuteCost.Till, tile =>
    {
        if (tile.Tilled) return true;
        tile.Tilled = true;
        return true;
    });

    public CommandResult Plant(Cell cell) => Work(cell, Terrain.Soil, _balance.StaminaCost.Plant, _balance.MinuteCost.Plant, tile =>
    {
        if (!tile.Tilled || tile.HasCrop) return false;
        if (Count(ItemId.TaroSeed) < 1)
        {
            LastReject = RejectReason.MissingSeed;
            return false;
        }
        _items[ItemId.TaroSeed] = Count(ItemId.TaroSeed) - 1;
        tile.HasCrop = true;
        tile.Growth = 0;
        return true;
    });

    public CommandResult Water(Cell cell) => Work(cell, Terrain.Soil, _balance.StaminaCost.Water, _balance.MinuteCost.Water, tile =>
    {
        if (!tile.Tilled) return false;
        tile.Watered = true;
        return true;
    });

    public CommandResult Harvest(Cell cell) => Work(cell, Terrain.Soil, _balance.StaminaCost.Harvest, _balance.MinuteCost.Harvest, tile =>
    {
        if (!tile.HasCrop)
        {
            LastReject = RejectReason.NoCrop;
            return false;
        }
        if (tile.Growth < _balance.TaroGrowthDays)
        {
            LastReject = RejectReason.NotMature;
            return false;
        }
        tile.HasCrop = false;
        tile.Growth = 0;
        tile.Watered = false;
        AddItem(ItemId.Taro, 1);
        return true;
    });

    public CommandResult Forage(Cell cell) => Work(cell, Terrain.Bush, _balance.StaminaCost.Forage, _balance.MinuteCost.Forage, tile =>
    {
        if (!tile.Fruit) return false;
        tile.Fruit = false;
        tile.FruitReadyDay = Day + _balance.FruitRegrowDays;
        AddItem(ItemId.Fruit, 1);
        return true;
    });

    public CommandResult BeginFishing(Cell cell)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!Prepare(cell, Terrain.Fishing, out var spent)) return spent;
        if (!Spend(_balance.StaminaCost.Fish, _balance.MinuteCost.Fish))
            return Reject(LastReject);
        IsFishing = true;
        Touch();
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
        if (hooked) AddItem(ItemId.Fish, 1);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Eat(ItemId item)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        var heal = item switch
        {
            ItemId.Fruit => _balance.FruitHeal,
            ItemId.Fish => _balance.FishHeal,
            _ => 0,
        };
        if (heal == 0 || Count(item) < 1) return Reject(RejectReason.MissingItem);
        AddItem(item, -1);
        Stamina = Math.Min(_balance.StaminaMax, Stamina + heal);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Sleep()
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (PlayerCell != TentCell) return Reject(RejectReason.BadCell);
        return CommitMorning() ? Done(RejectReason.None, true) : Reject(RejectReason.SaveFailed);
    }

    public CommandResult BuySeed(int count)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!MerchantPresent || !InReach(BoatCell)) return Reject(MerchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
        if (count < 1) return Reject(RejectReason.BadCell);
        var cost = _balance.SeedPrice * count;
        if (Gold < cost) return Reject(RejectReason.NotEnoughGold);
        Gold -= cost;
        AddItem(ItemId.TaroSeed, count);
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Sell(ItemId item, int count)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (!MerchantPresent || !InReach(BoatCell)) return Reject(MerchantPresent ? RejectReason.BadCell : RejectReason.MerchantAbsent);
        var price = SellPrice(item);
        if (price == 0 || count < 1 || Count(item) < count) return Reject(RejectReason.MissingItem);
        AddItem(item, -count);
        Gold += price * count;
        Touch();
        return Done(RejectReason.None, true);
    }

    public CommandResult Talk(Cell cell)
    {
        if (IsFishing) return Reject(RejectReason.AlreadyFishing);
        if (cell != BoatCell || !InReach(cell)) return Reject(RejectReason.BadCell);
        if (!MerchantPresent) return Reject(RejectReason.MerchantAbsent);
        IReadOnlyList<string> lines;
        if (!IntroSeen)
        {
            IntroSeen = true;
            lines = _text.Intro;
        }
        else
        {
            lines = new[] { _text.MerchantReturn };
        }
        Touch();
        LastReject = RejectReason.None;
        return CommandResult.Success(lines);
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
        next.Day += 1;
        next.TimeMinutes = 0;
        next.Stamina = _balance.StaminaMax;
        foreach (var tile in next.Cells)
        {
            var terrain = _tiles[tile.X, tile.Y].Terrain;
            if (terrain == Terrain.Soil && tile.HasCrop && tile.Watered && tile.Growth < _balance.TaroGrowthDays)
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
            Version = 1,
            Day = Day,
            TimeMinutes = TimeMinutes,
            Stamina = Stamina,
            Gold = Gold,
            IntroSeen = IntroSeen,
            PoseX = Pose.X,
            PoseZ = Pose.Z,
            PoseYaw = Pose.Yaw,
            Inventory = _items.ToDictionary(pair => pair.Key.ToString(), pair => pair.Value),
        };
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
        IntroSeen = dto.IntroSeen;
        IsFishing = false;
        foreach (var tile in dto.Cells)
        {
            var cell = _tiles[tile.X, tile.Y];
            cell.Tilled = tile.Tilled;
            cell.Watered = tile.Watered;
            cell.HasCrop = tile.HasCrop;
            cell.Growth = tile.Growth;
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

    private void AddItem(ItemId item, int count)
    {
        var next = Count(item) + count;
        if (next <= 0) _items.Remove(item);
        else _items[item] = next;
    }

    private Cell PlayerCell => new((int)Math.Floor(Pose.X), (int)Math.Floor(Pose.Z));

    private bool InReach(Cell cell)
    {
        var player = PlayerCell;
        return Math.Max(Math.Abs(cell.X - player.X), Math.Abs(cell.Y - player.Y)) <= 1;
    }

    private static bool InMap(Cell cell) => cell.X is >= 0 and < Width && cell.Y is >= 0 and < Height;
    private Tile TileAt(Cell cell) => InMap(cell) ? _tiles[cell.X, cell.Y] : new Tile { Terrain = Terrain.Tree };

    private void Touch() => Revision++;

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
        RejectReason.AlreadyFishing => "alreadyFishing",
        RejectReason.DayEnded => "dayEnded",
        RejectReason.SaveFailed => "saveFailed",
        _ => "",
    };

    internal void DebugSetStamina(int value) => Stamina = Math.Clamp(value, 0, _balance.StaminaMax);
    internal void DebugAddGold(int delta) => Gold = Math.Max(0, Gold + delta);
    internal void DebugGive(ItemId item, int count) { if (count > 0) AddItem(item, count); Touch(); }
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
            if (tile.HasCrop && tile.Growth < _balance.TaroGrowthDays) tile.Growth += 1;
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
    public bool Fruit { get; set; }
    public int FruitReadyDay { get; set; }
}

public sealed class SimDebug
{
    private readonly SimWorld _world;
    internal SimDebug(SimWorld world) => _world = world;
    public void SetStamina(int value) => _world.DebugSetStamina(value);
    public void AddGold(int delta) => _world.DebugAddGold(delta);
    public void GiveItem(ItemId item, int count) => _world.DebugGive(item, count);
    public void FillStamina() => _world.DebugFill();
    public void AddHours(int hours) => _world.DebugAddHours(hours);
    public void JumpToNextMerchantDay() => _world.DebugJump();
    public CommandResult SleepNow() => _world.DebugSleep();
    public void WaterAll() => _world.DebugWaterAll();
    public void GrowAllCrops() => _world.DebugGrow();
}

public sealed class SaveDto
{
    public int Version { get; set; }
    public int Day { get; set; }
    public int TimeMinutes { get; set; }
    public int Stamina { get; set; }
    public int Gold { get; set; }
    public bool IntroSeen { get; set; }
    public float PoseX { get; set; }
    public float PoseZ { get; set; }
    public float PoseYaw { get; set; }
    public Dictionary<string, int> Inventory { get; set; } = new();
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
    public bool Fruit { get; set; }
    public int FruitReadyDay { get; set; }
}
