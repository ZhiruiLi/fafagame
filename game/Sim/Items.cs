using System.Text.Json;

namespace Fafagame.Sim;

public interface IItemBehavior;

public sealed record ToolBehavior(string Action) : IItemBehavior;
public sealed record FoodBehavior(int Heal) : IItemBehavior;
public sealed record SellableBehavior(int Price) : IItemBehavior;
public sealed record BuyableBehavior(int Price) : IItemBehavior;
public sealed record SeedBehavior(string Crop) : IItemBehavior;
public sealed record WeaponBehavior(int Damage) : IItemBehavior;
public sealed record BackpackBehavior(int Slots) : IItemBehavior;

public static class ItemBehaviors
{
    private static readonly Dictionary<string, Func<JsonElement, IItemBehavior>> Parsers = new(StringComparer.OrdinalIgnoreCase)
    {
        ["tool"] = element => new ToolBehavior(RequiredString(element, "action")),
        ["food"] = element => new FoodBehavior(RequiredInt(element, "heal")),
        ["sellable"] = element => new SellableBehavior(RequiredInt(element, "price")),
        ["buyable"] = element => new BuyableBehavior(RequiredInt(element, "price")),
        ["seed"] = element => new SeedBehavior(RequiredString(element, "crop")),
        ["weapon"] = element => new WeaponBehavior(RequiredInt(element, "damage")),
        ["backpack"] = element => new BackpackBehavior(RequiredInt(element, "slots")),
    };

    public static void Register(string type, Func<JsonElement, IItemBehavior> parse) => Parsers[type] = parse;

    public static IItemBehavior Parse(JsonElement element)
    {
        var type = RequiredString(element, "type");
        if (!Parsers.TryGetValue(type, out var parse))
            throw new InvalidDataException($"Unknown item behavior '{type}'.");
        return parse(element);
    }

    private static string RequiredString(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) ? value.GetString() ?? "" : "";

    private static int RequiredInt(JsonElement element, string name) =>
        element.TryGetProperty(name, out var value) && value.TryGetInt32(out var number) ? number : 0;
}

public sealed class ItemDef
{
    public required string Id { get; init; }
    public required string Name { get; init; }
    public required string Icon { get; init; }
    public int MaxStack { get; init; } = 1;
    public IReadOnlyList<IItemBehavior> Behaviors { get; init; } = Array.Empty<IItemBehavior>();

    public bool TryGet<T>(out T behavior) where T : class, IItemBehavior
    {
        foreach (var candidate in Behaviors)
        {
            if (candidate is T typed)
            {
                behavior = typed;
                return true;
            }
        }

        behavior = null!;
        return false;
    }

    public static ItemDef Parse(JsonElement element)
    {
        var behaviors = new List<IItemBehavior>();
        if (element.TryGetProperty("behaviors", out var list))
        {
            foreach (var behavior in list.EnumerateArray())
                behaviors.Add(ItemBehaviors.Parse(behavior));
        }

        return new ItemDef
        {
            Id = element.GetProperty("id").GetString() ?? "",
            Name = element.TryGetProperty("name", out var name) ? name.GetString() ?? "" : "",
            Icon = element.TryGetProperty("icon", out var icon) ? icon.GetString() ?? "" : "",
            MaxStack = element.TryGetProperty("maxStack", out var stack) && stack.TryGetInt32(out var size) ? Math.Max(1, size) : 1,
            Behaviors = behaviors,
        };
    }
}

public sealed class CropDef
{
    public required string Id { get; init; }
    public required string Produce { get; init; }
    public int GrowthDays { get; init; }
}

public sealed class ItemCatalog
{
    private readonly Dictionary<string, ItemDef> _items;
    private readonly Dictionary<string, CropDef> _crops;

    public int BaseSlots { get; }
    public int HotbarSlots { get; }
    public string BushProduce { get; }
    public string FishProduce { get; }
    public IReadOnlyList<ItemStack?> Starting { get; }
    public IReadOnlyList<ItemDef> Items { get; }

    private ItemCatalog(int baseSlots, int hotbarSlots, string bush, string fish, IReadOnlyList<ItemDef> items, IReadOnlyList<CropDef> crops, IReadOnlyList<ItemStack?> starting)
    {
        BaseSlots = baseSlots;
        HotbarSlots = hotbarSlots;
        BushProduce = bush;
        FishProduce = fish;
        Items = items;
        Starting = starting;
        _items = items.ToDictionary(item => item.Id, StringComparer.Ordinal);
        _crops = crops.ToDictionary(crop => crop.Id, StringComparer.Ordinal);
    }

    public ItemDef? Find(string id) => _items.GetValueOrDefault(id);
    public ItemDef Require(string id) => Find(id) ?? throw new InvalidDataException($"Unknown item '{id}'.");
    public CropDef? FindCrop(string id) => _crops.GetValueOrDefault(id);
    public CropDef RequireCrop(string id) => FindCrop(id) ?? throw new InvalidDataException($"Unknown crop '{id}'.");

    public static ItemCatalog Load(string contentDir)
    {
        var json = File.ReadAllText(Path.Combine(contentDir, "items.json"));
        using var document = JsonDocument.Parse(json);
        var root = document.RootElement;
        var pack = root.GetProperty("backpack");
        var sources = root.GetProperty("sources");
        var items = root.GetProperty("items").EnumerateArray().Select(ItemDef.Parse).ToList();
        var crops = root.GetProperty("crops").EnumerateArray().Select(element => new CropDef
        {
            Id = element.GetProperty("id").GetString() ?? "",
            Produce = element.GetProperty("produce").GetString() ?? "",
            GrowthDays = element.GetProperty("growthDays").GetInt32(),
        }).ToList();
        var starting = new List<ItemStack?>();
        foreach (var slot in root.GetProperty("starting").EnumerateArray())
        {
            if (slot.ValueKind == JsonValueKind.Null)
                starting.Add(null);
            else
                starting.Add(new ItemStack(slot.GetProperty("id").GetString() ?? "", slot.GetProperty("count").GetInt32()));
        }

        return new ItemCatalog(
            pack.GetProperty("baseSlots").GetInt32(),
            pack.GetProperty("hotbarSlots").GetInt32(),
            sources.GetProperty("bush").GetString() ?? "",
            sources.GetProperty("fishing").GetString() ?? "",
            items,
            crops,
            starting);
    }
}

public sealed class SaveSlot
{
    public string Id { get; set; } = "";
    public int Count { get; set; }
}

public sealed class ItemStack
{
    public string Id { get; set; } = "";
    public int Count { get; set; }

    public ItemStack() { }

    public ItemStack(string id, int count)
    {
        Id = id;
        Count = count;
    }
}

public sealed class Inventory
{
    private ItemStack?[] _slots;

    public int BaseSlots { get; }
    public int HotbarSlots { get; }
    public int Capacity => _slots.Length;
    public string? EquippedPack { get; private set; }
    public IReadOnlyList<ItemStack?> Slots => _slots;

    public Inventory(int baseSlots, int hotbarSlots)
    {
        BaseSlots = Math.Max(1, baseSlots);
        HotbarSlots = Math.Clamp(hotbarSlots, 1, BaseSlots);
        _slots = new ItemStack?[BaseSlots];
    }

    public ItemStack? Slot(int index) => index >= 0 && index < _slots.Length ? _slots[index] : null;

    public int Count(string id)
    {
        var total = 0;
        foreach (var slot in _slots)
            if (slot != null && slot.Id == id)
                total += slot.Count;
        return total;
    }

    public bool CanAdd(string id, int count, int maxStack)
    {
        if (count <= 0) return false;
        var remaining = count;
        foreach (var slot in _slots)
        {
            if (slot != null && slot.Id == id)
                remaining -= Math.Max(0, maxStack - slot.Count);
        }

        if (remaining <= 0) return true;
        var empty = _slots.Count(slot => slot == null);
        return empty * maxStack >= remaining;
    }

    public bool TryAdd(string id, int count, int maxStack)
    {
        if (!CanAdd(id, count, maxStack)) return false;
        var remaining = count;
        for (var i = 0; i < _slots.Length && remaining > 0; i++)
        {
            var slot = _slots[i];
            if (slot == null || slot.Id != id || slot.Count >= maxStack) continue;
            var moved = Math.Min(maxStack - slot.Count, remaining);
            slot.Count += moved;
            remaining -= moved;
        }

        for (var i = 0; i < _slots.Length && remaining > 0; i++)
        {
            if (_slots[i] != null) continue;
            var moved = Math.Min(maxStack, remaining);
            _slots[i] = new ItemStack(id, moved);
            remaining -= moved;
        }

        return remaining == 0;
    }

    public bool TryRemove(string id, int count)
    {
        if (count <= 0 || Count(id) < count) return false;
        for (var i = _slots.Length - 1; i >= 0 && count > 0; i--)
        {
            var slot = _slots[i];
            if (slot == null || slot.Id != id) continue;
            var moved = Math.Min(slot.Count, count);
            slot.Count -= moved;
            count -= moved;
            if (slot.Count <= 0) _slots[i] = null;
        }

        return true;
    }

    public bool TryRemoveFromSlot(int index, int count)
    {
        var slot = Slot(index);
        if (slot == null || count <= 0 || slot.Count < count) return false;
        slot.Count -= count;
        if (slot.Count <= 0) _slots[index] = null;
        return true;
    }

    public bool MoveOrMerge(int from, int to, Func<string, int> getMaxStack)
    {
        if (from == to || from < 0 || to < 0 || from >= _slots.Length || to >= _slots.Length) return false;
        var src = _slots[from];
        if (src == null) return false;
        var dst = _slots[to];
        if (dst != null && dst.Id == src.Id)
        {
            var max = Math.Max(1, getMaxStack(dst.Id));
            if (dst.Count < max)
            {
                var moved = Math.Min(max - dst.Count, src.Count);
                dst.Count += moved;
                src.Count -= moved;
                if (src.Count <= 0) _slots[from] = null;
                return true;
            }
        }

        (_slots[from], _slots[to]) = (_slots[to], _slots[from]);
        return true;
    }

    public bool MoveOne(int from, int to, Func<string, int> getMaxStack)
    {
        if (from == to || from < 0 || to < 0 || from >= _slots.Length || to >= _slots.Length) return false;
        var src = _slots[from];
        if (src == null || src.Count <= 0) return false;
        var dst = _slots[to];
        var max = Math.Max(1, getMaxStack(src.Id));
        if (dst == null)
        {
            _slots[to] = new ItemStack(src.Id, 1);
            src.Count -= 1;
            if (src.Count <= 0) _slots[from] = null;
            return true;
        }

        if (dst.Id == src.Id && dst.Count < max)
        {
            dst.Count += 1;
            src.Count -= 1;
            if (src.Count <= 0) _slots[from] = null;
            return true;
        }

        return false;
    }

    public bool QuickMove(int from, Func<string, int> getMaxStack)
    {
        if (from < 0 || from >= _slots.Length || _slots.Length <= HotbarSlots) return false;
        var src = _slots[from];
        if (src == null) return false;
        var start = from < HotbarSlots ? HotbarSlots : 0;
        var end = from < HotbarSlots ? _slots.Length : HotbarSlots;
        var max = Math.Max(1, getMaxStack(src.Id));
        var changed = false;

        for (var i = start; i < end && src.Count > 0; i++)
        {
            var dst = _slots[i];
            if (dst == null || dst.Id != src.Id || dst.Count >= max) continue;
            var moved = Math.Min(max - dst.Count, src.Count);
            dst.Count += moved;
            src.Count -= moved;
            changed = true;
        }

        for (var i = start; i < end && src.Count > 0; i++)
        {
            if (_slots[i] != null) continue;
            var moved = Math.Min(max, src.Count);
            _slots[i] = new ItemStack(src.Id, moved);
            src.Count -= moved;
            changed = true;
        }

        if (src.Count <= 0) _slots[from] = null;
        return changed;
    }

    public bool CanShrinkTo(int capacity)
    {
        for (var i = Math.Max(0, capacity); i < _slots.Length; i++)
            if (_slots[i] != null)
                return false;
        return true;
    }

    public bool HasEmptyInRange(int start, int endExclusive)
    {
        var lo = Math.Max(0, start);
        var hi = Math.Min(_slots.Length, endExclusive);
        for (var i = lo; i < hi; i++)
            if (_slots[i] == null)
                return true;
        return false;
    }

    public void Sort(Func<string, int> getOrder, Func<string, int> getMaxStack)
    {
        var merged = new List<ItemStack>();
        foreach (var slot in _slots)
        {
            if (slot == null || slot.Count <= 0) continue;
            var remaining = slot.Count;
            var max = Math.Max(1, getMaxStack(slot.Id));
            foreach (var existing in merged)
            {
                if (existing.Id != slot.Id || existing.Count >= max) continue;
                var moved = Math.Min(max - existing.Count, remaining);
                existing.Count += moved;
                remaining -= moved;
                if (remaining == 0) break;
            }

            while (remaining > 0)
            {
                var chunk = Math.Min(max, remaining);
                merged.Add(new ItemStack(slot.Id, chunk));
                remaining -= chunk;
            }
        }

        merged.Sort((a, b) =>
        {
            var order = getOrder(a.Id).CompareTo(getOrder(b.Id));
            if (order != 0) return order;
            var id = string.CompareOrdinal(a.Id, b.Id);
            return id != 0 ? id : b.Count.CompareTo(a.Count);
        });

        for (var i = 0; i < _slots.Length; i++)
            _slots[i] = i < merged.Count ? merged[i] : null;
    }

    public void Swap(int a, int b)
    {
        if (a == b || a < 0 || b < 0 || a >= _slots.Length || b >= _slots.Length) return;
        (_slots[a], _slots[b]) = (_slots[b], _slots[a]);
    }

    public void Resize(int capacity, string? packId)
    {
        capacity = Math.Max(BaseSlots, capacity);
        if (capacity < _slots.Length)
        {
            for (var i = capacity; i < _slots.Length; i++)
                if (_slots[i] != null)
                    throw new InvalidOperationException("Cannot shrink a backpack that still holds items.");
        }

        var next = new ItemStack?[capacity];
        Array.Copy(_slots, next, Math.Min(_slots.Length, next.Length));
        _slots = next;
        EquippedPack = packId;
    }

    public void LoadStarting(IReadOnlyList<ItemStack?> starting)
    {
        for (var i = 0; i < _slots.Length && i < starting.Count; i++)
        {
            var slot = starting[i];
            _slots[i] = slot == null || slot.Count <= 0 ? null : new ItemStack(slot.Id, slot.Count);
        }
    }

    public void Load(IReadOnlyList<SaveSlot?> slots, string? packId, int capacity)
    {
        Resize(Math.Max(capacity, slots.Count), packId);
        for (var i = 0; i < _slots.Length; i++)
            _slots[i] = null;
        for (var i = 0; i < slots.Count && i < _slots.Length; i++)
        {
            var slot = slots[i];
            if (slot == null || slot.Count <= 0 || string.IsNullOrEmpty(slot.Id)) continue;
            _slots[i] = new ItemStack(slot.Id, slot.Count);
        }
    }

    public List<SaveSlot?> Capture()
    {
        var slots = new List<SaveSlot?>(_slots.Length);
        foreach (var slot in _slots)
            slots.Add(slot == null ? null : new SaveSlot { Id = slot.Id, Count = slot.Count });
        return slots;
    }
}
