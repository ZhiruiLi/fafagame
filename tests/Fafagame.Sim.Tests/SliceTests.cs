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
        return world;
    }

    [Fact]
    public void Unwatered_taro_does_not_grow_and_watered_taro_matures_on_day_five()
    {
        var dry = NewWorld();
        Assert.True(dry.Till(new Cell(8, 8)).Ok);
        Assert.True(dry.Plant(new Cell(8, 8)).Ok);
        dry.Debug.SleepNow();
        Assert.Equal(0, dry.GrowthAt(new Cell(8, 8)));

        var wet = NewWorld();
        Assert.True(wet.Till(new Cell(8, 8)).Ok);
        Assert.True(wet.Plant(new Cell(8, 8)).Ok);
        for (var day = 0; day < 4; day++)
        {
            Assert.True(wet.Water(new Cell(8, 8)).Ok);
            wet.Debug.SleepNow();
        }

        Assert.Equal(5, wet.Day);
        Assert.Equal(4, wet.GrowthAt(new Cell(8, 8)));
        Assert.True(wet.Harvest(new Cell(8, 8)).Ok);
        Assert.Equal(1, wet.Count(ItemId.Taro));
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
        world.Debug.GiveItem(ItemId.Fruit, 1);
        world.Debug.GiveItem(ItemId.Fish, 1);
        world.Debug.SetStamina(10);
        Assert.True(world.Eat(ItemId.Fruit).Ok);
        Assert.Equal(40, world.Stamina);
        Assert.Equal(0, world.Count(ItemId.Fruit));
        world.Debug.SetStamina(80);
        Assert.True(world.Eat(ItemId.Fish).Ok);
        Assert.Equal(100, world.Stamina);
        Assert.Equal(0, world.Count(ItemId.Fish));
    }

    [Fact]
    public void Merchant_schedule_prices_and_intro()
    {
        var world = NewWorld();
        world.SyncPose(new Pose(12.5f, 4.5f, 0f));
        Assert.True(world.MerchantPresent);
        Assert.Equal(4, world.Talk(new Cell(12, 3)).Lines.Count);
        Assert.True(world.IntroSeen);
        Assert.Single(world.Talk(new Cell(12, 3)).Lines);

        world.Debug.GiveItem(ItemId.Taro, 1);
        Assert.True(world.Sell(ItemId.Taro, 1).Ok);
        Assert.Equal(60, world.Gold);
        Assert.False(world.BuySeed(4).Ok);
        Assert.Equal(RejectReason.NotEnoughGold, world.BuySeed(4).Reason);

        world.Debug.JumpToNextMerchantDay();
        Assert.Equal(8, world.Day);
        Assert.True(world.MerchantPresent);
        world.Debug.SleepNow();
        Assert.Equal(9, world.Day);
        Assert.False(world.MerchantPresent);

        var second = NewWorld();
        second.Debug.SleepNow();
        Assert.Equal(2, second.Day);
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
        world.Debug.GiveItem(ItemId.Taro, 2);
        world.SyncPose(new Pose(8.5f, 8.5f, 0.4f));
        world.Till(new Cell(8, 8));
        world.Plant(new Cell(8, 8));
        world.Water(new Cell(8, 8));
        world.Debug.SleepNow();

        var path = Path.Combine(Path.GetTempPath(), "fafagame-slice-" + Guid.NewGuid().ToString("N") + ".json");
        Assert.True(world.Save(path).Ok);
        var loaded = SimWorld.TryLoad(path, ContentDir, out var failed);
        File.Delete(path);
        Assert.False(failed);
        Assert.Equal(world.Day, loaded.Day);
        Assert.Equal(2, loaded.Count(ItemId.Taro));
        Assert.Equal(1, loaded.GrowthAt(new Cell(8, 8)));
        Assert.True(loaded.IntroSeen);
    }

    [Fact]
    public void Debug_jump_water_and_grow()
    {
        var world = NewWorld();
        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        world.Till(new Cell(8, 8));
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
        Assert.NotEmpty(world.Text.Prompts.GuideTalkMerchant);
        Assert.Equal(8, world.NextMerchantDay);
    }
}
