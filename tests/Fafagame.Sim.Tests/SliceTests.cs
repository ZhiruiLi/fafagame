using Fafagame.Sim;
using Xunit;

namespace Fafagame.Sim.Tests;

public class SliceTests
{
    private static string ContentDir =>
        Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "game", "Content"));

    private static SimWorld NewWorld()
    {
        var world = SimWorld.CreateNew(ContentDir);
        world.SyncPose(new Pose(7.5f, 8.5f, 0f));
        var opening = world.TakeAutoDialogue();
        Assert.NotNull(opening);
        Assert.True(world.CompleteAutoDialogue(opening!.Id));
        return world;
    }

    [Fact]
    public void Unwatered_taro_does_not_grow_and_watered_taro_matures_on_day_five()
    {
        var dry = NewWorld();
        Assert.True(dry.Till(new Cell(8, 8)).Ok);
        Assert.True(dry.SelectSlot(SlotOf(dry, "taro_seed")).Ok);
        Assert.True(dry.Plant(new Cell(8, 8)).Ok);
        dry.Debug.SleepNow();
        Assert.Equal(0, dry.GrowthAt(new Cell(8, 8)));

        var wet = NewWorld();
        Assert.True(wet.Till(new Cell(8, 8)).Ok);
        Assert.True(wet.SelectSlot(SlotOf(wet, "taro_seed")).Ok);
        Assert.True(wet.Plant(new Cell(8, 8)).Ok);
        Assert.True(wet.SelectSlot(SlotOf(wet, "watering_can")).Ok);
        for (var day = 0; day < 4; day++)
        {
            Assert.True(wet.Water(new Cell(8, 8)).Ok);
            wet.Debug.SleepNow();
        }

        Assert.Equal(5, wet.Day);
        Assert.Equal(4, wet.GrowthAt(new Cell(8, 8)));
        Assert.True(wet.Harvest(new Cell(8, 8)).Ok);
        Assert.Equal(1, wet.Count("taro"));
        Assert.Equal(0, wet.GrowthAt(new Cell(8, 8)));
    }

    [Fact]
    public void Till_without_stamina_changes_nothing()
    {
        var world = NewWorld();
        world.Debug.SetStamina(7);
        var minutes = world.TimeMinutes;
        var result = world.Till(new Cell(8, 8));
        Assert.False(result.Ok);
        Assert.Equal(RejectReason.NotEnoughStamina, result.Reason);
        Assert.Equal(7, world.Stamina);
        Assert.Equal(minutes, world.TimeMinutes);
        Assert.False(world.IsTilled(new Cell(8, 8)));
    }

    [Fact]
    public void Eating_restores_stamina_and_caps_at_100()
    {
        var world = NewWorld();
        Assert.True(world.Debug.GiveItem("fruit", 1));
        Assert.True(world.Debug.GiveItem("fish", 1));
        world.Debug.SetStamina(10);
        Assert.True(world.EatSlot(SlotOf(world, "fruit")).Ok);
        Assert.Equal(40, world.Stamina);
        Assert.Equal(0, world.Count("fruit"));
        world.Debug.SetStamina(80);
        Assert.True(world.EatSlot(SlotOf(world, "fish")).Ok);
        Assert.Equal(100, world.Stamina);
        Assert.Equal(0, world.Count("fish"));
    }

    [Fact]
    public void Merchant_schedule_prices_and_intro()
    {
        var world = NewWorld();
        world.SyncPose(new Pose(12.5f, 4.5f, 0f));
        Assert.True(world.MerchantPresent);
        Assert.True(world.OpeningSeen);
        var talk = world.Talk(new Cell(12, 3));
        Assert.Equal("先把地锄开，再种下种子，然后浇上水。", Assert.Single(talk.Lines));
        Assert.False(talk.OpenShop);
        Assert.Single(world.Talk(new Cell(12, 3)).Lines);

        Assert.True(world.Debug.GiveItem("taro", 1));
        Assert.True(world.Sell("taro", 1).Ok);
        Assert.Equal(60, world.Gold);
        Assert.False(world.Buy("taro_seed", 4).Ok);
        Assert.Equal(RejectReason.NotEnoughGold, world.Buy("taro_seed", 4).Reason);

        world.Debug.JumpToNextMerchantDay();
        Assert.Equal(8, world.Day);
        Assert.True(world.MerchantPresent);
        world.Debug.SetRestTold(true);
        world.Debug.SleepNow();
        Assert.Equal(9, world.Day);
        Assert.False(world.MerchantPresent);

        var second = NewWorld();
        second.Debug.SleepNow();
        Assert.Equal(2, second.Day);
        Assert.True(second.MerchantPresent);
        second.Debug.SetRestTold(true);
        second.Debug.SleepNow();
        Assert.Equal(3, second.Day);
        Assert.False(second.MerchantPresent);
    }

    [Fact]
    public void Fruit_returns_on_the_morning_two_days_later()
    {
        var world = NewWorld();
        world.SyncPose(new Pose(6.5f, 8.5f, 0f));
        Assert.True(world.FruitReady(new Cell(6, 7)));
        Assert.True(world.Forage(new Cell(6, 7)).Ok);
        Assert.False(world.FruitReady(new Cell(6, 7)));
        world.Debug.SleepNow();
        Assert.Equal(2, world.Day);
        Assert.False(world.FruitReady(new Cell(6, 7)));
        world.Debug.SleepNow();
        Assert.Equal(3, world.Day);
        Assert.True(world.FruitReady(new Cell(6, 7)));
    }

    [Fact]
    public void Save_roundtrip_keeps_day_inventory_growth_and_intro()
    {
        var world = NewWorld();
        world.SyncPose(new Pose(12.5f, 4.5f, 0f));
        world.Talk(new Cell(12, 3));
        Assert.True(world.Debug.GiveItem("taro", 2));
        world.SyncPose(new Pose(8.5f, 8.5f, 0.4f));
        world.Till(new Cell(8, 8));
        world.SelectSlot(SlotOf(world, "taro_seed"));
        world.Plant(new Cell(8, 8));
        world.SelectSlot(SlotOf(world, "watering_can"));
        world.Water(new Cell(8, 8));
        world.Debug.SleepNow();

        var path = Path.Combine(Path.GetTempPath(), "fafagame-slice-" + Guid.NewGuid().ToString("N") + ".json");
        Assert.True(world.Save(path).Ok);
        var loaded = SimWorld.TryLoad(path, ContentDir, out var failed);
        File.Delete(path);
        Assert.False(failed);
        Assert.Equal(world.Day, loaded.Day);
        Assert.Equal(2, loaded.Count("taro"));
        Assert.Equal(1, loaded.GrowthAt(new Cell(8, 8)));
        Assert.True(loaded.IntroSeen);
    }

    [Fact]
    public void Debug_jump_water_and_grow()
    {
        var world = NewWorld();
        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        world.Till(new Cell(8, 8));
        world.SelectSlot(SlotOf(world, "taro_seed"));
        world.Plant(new Cell(8, 8));
        world.Debug.JumpToNextMerchantDay();
        Assert.Equal(8, world.Day);
        Assert.Equal(0, world.TimeMinutes);
        world.Debug.WaterAll();
        Assert.True(world.IsWatered(new Cell(8, 8)));
        world.Debug.GrowAllCrops();
        Assert.Equal(1, world.GrowthAt(new Cell(8, 8)));
        world.Debug.GrowAllCrops();
        world.Debug.GrowAllCrops();
        world.Debug.GrowAllCrops();
        Assert.Equal(4, world.GrowthAt(new Cell(8, 8)));
        Assert.True(world.Harvest(new Cell(8, 8)).Ok);
    }

    [Fact]
    public void Localization_loads_feedback_and_prompt_strings()
    {
        var world = NewWorld();
        Assert.Equal(100, world.StaminaMax);
        Assert.Equal(4, world.TaroGrowthDays);
        Assert.NotEmpty(world.Text.Feedback.Tilled);
        Assert.NotEmpty(world.Text.Feedback.Planted);
        Assert.NotEmpty(world.Text.Feedback.FishCaught);
        Assert.NotEmpty(world.Text.Prompts.StaminaBar);
        Assert.NotEmpty(world.Text.Prompts.TalkMerchant);
        Assert.Equal("要买卖什么，直接说。", world.Text.MerchantReturn);
        Assert.Equal(7, world.Text.Weekdays.Count);
        Assert.Equal("星期日", world.Text.Weekdays[0]);
        Assert.Equal("继续游戏", world.Text.Welcome.Continue);
        Assert.Equal("新游戏", world.Text.Welcome.NewGame);
        Assert.Equal(8, world.NextMerchantDay);
    }

    [Fact]
    public void Items_are_registered_stacks_in_a_six_slot_pack()
    {
        var world = NewWorld();
        Assert.Equal(6, world.Bag.Capacity);
        Assert.Equal(6, world.HotbarSlots);
        Assert.Equal("hoe", world.Bag.Slot(0)!.Id);
        Assert.Equal(5, world.Count("taro_seed"));

        var fruit = world.Catalog.Require("fruit");
        Assert.True(fruit.TryGet<FoodBehavior>(out var food));
        Assert.Equal(30, food.Heal);
        Assert.True(fruit.TryGet<SellableBehavior>(out var sell));
        Assert.Equal(10, sell.Price);
        Assert.True(world.Catalog.Require("hoe").TryGet<ToolBehavior>(out var tool));
        Assert.Equal("till", tool.Action);

        using var extra = System.Text.Json.JsonDocument.Parse("""
            {"id":"skewer","name":"烤串","icon":"fish","maxStack":1,"behaviors":[{"type":"food","heal":5},{"type":"weapon","damage":3},{"type":"sellable","price":8}]}
            """);
        var skewer = ItemDef.Parse(extra.RootElement);
        Assert.True(skewer.TryGet<WeaponBehavior>(out var weapon));
        Assert.Equal(3, weapon.Damage);
        Assert.True(skewer.TryGet<FoodBehavior>(out _));

        world.Debug.SetRodGift(RodGiftState.Delivered);
        Assert.True(world.Debug.GiveItem("fruit", 1));
        Assert.True(world.Debug.GiveItem("fish", 1));
        Assert.True(world.Debug.GiveItem("taro", 1));
        Assert.False(world.Debug.GiveItem("satchel", 1));
        Assert.Equal(RejectReason.InventoryFull, world.LastReject);
        Assert.Equal(0, world.Count("satchel"));

        world = NewWorld();
        Assert.True(world.Debug.GiveItem("satchel", 1));
        Assert.True(world.Debug.EquipPack("satchel"));
        Assert.Equal(12, world.Bag.Capacity);
        Assert.Equal(6, world.HotbarSlots);
        Assert.Equal(0, world.Count("satchel"));
        Assert.Equal("satchel", world.Bag.EquippedPack);

        // Held item state reflects active hotbar slot, including empty-handed
        Assert.Equal("hoe", world.HeldDef?.Id);
        Assert.True(world.SelectSlot(3).Ok);
        Assert.Null(world.HeldStack);
        Assert.Null(world.HeldDef);

        // Quick-move seed stack from hotbar slot 2 to expanded row [6..11] and back
        Assert.True(world.QuickMoveSlot(2).Ok);
        Assert.Null(world.Bag.Slot(2));
        Assert.Equal("taro_seed", world.Bag.Slot(6)?.Id);
        Assert.Equal(5, world.Bag.Slot(6)?.Count);

        // Cannot unequip backpack while extra slot 6 holds an item
        var blockedUnequip = world.UnequipPack();
        Assert.False(blockedUnequip.Ok);
        Assert.Equal(RejectReason.InventoryFull, blockedUnequip.Reason);
        Assert.Equal(12, world.Bag.Capacity);

        // Split 1 seed into empty slot 7, merge back via MoveSlot, then quick-move back and unequip
        Assert.True(world.MoveOneFromSlot(6, 7).Ok);
        Assert.Equal(4, world.Bag.Slot(6)?.Count);
        Assert.Equal(1, world.Bag.Slot(7)?.Count);
        Assert.True(world.MoveSlot(7, 6).Ok);
        Assert.Equal(5, world.Bag.Slot(6)?.Count);
        Assert.Null(world.Bag.Slot(7));
        Assert.True(world.QuickMoveSlot(6).Ok);
        Assert.Equal(5, world.Bag.Slot(2)?.Count);

        Assert.True(world.UnequipPack().Ok);
        Assert.Equal(6, world.Bag.Capacity);
        Assert.Null(world.Bag.EquippedPack);
        Assert.Equal(1, world.Count("satchel"));

        // Re-equip and save roundtrip keeps expanded capacity and pack slot
        Assert.True(world.Debug.EquipPack("satchel"));
        Assert.True(world.QuickMoveSlot(2).Ok);
        var packSave = Path.Combine(Path.GetTempPath(), "fafagame-pack-" + Guid.NewGuid().ToString("N") + ".json");
        Assert.True(world.Save(packSave).Ok);
        var loadedPack = SimWorld.TryLoad(packSave, ContentDir, out var packFailed);
        File.Delete(packSave);
        Assert.False(packFailed);
        Assert.Equal(12, loadedPack.Bag.Capacity);
        Assert.Equal("satchel", loadedPack.Bag.EquippedPack);
        Assert.Equal("taro_seed", loadedPack.Bag.Slot(6)?.Id);
        Assert.Equal(5, loadedPack.Bag.Slot(6)?.Count);
    }

    private static int SlotOf(SimWorld world, string id)
    {
        for (var i = 0; i < world.Bag.Capacity; i++)
            if (world.Bag.Slot(i)?.Id == id)
                return i;
        return -1;
    }
}
