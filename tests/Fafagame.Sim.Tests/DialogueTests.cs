using Fafagame.Sim;
using Xunit;

namespace Fafagame.Sim.Tests;

public class DialogueTests
{
    private static string ContentDir =>
        Path.GetFullPath(Path.Combine(AppContext.BaseDirectory, "..", "..", "..", "..", "..", "game", "Content"));

    private static SimWorld Fresh() => SimWorld.CreateNew(ContentDir);

    [Fact]
    public void New_game_starts_empty_and_opening_grants_tools_once()
    {
        var world = Fresh();
        Assert.Equal(0, world.Count("hoe"));
        Assert.Equal(0, world.Count("watering_can"));
        Assert.Equal(0, world.Count("taro_seed"));
        Assert.Equal(0, world.Count("fishing_rod"));
        Assert.Equal(0, world.Gold);

        var opening = world.TakeAutoDialogue();
        Assert.NotNull(opening);
        Assert.Equal(SimWorld.OpeningDialogueId, opening!.Id);
        Assert.Equal(
            new[]
            {
                "你刚到这座岛上，身上什么都没有。",
                "这把锄头、这只水壶，还有这些沙芋种子，拿去用。",
                "地锄开，种子埋下，再浇上水，沙芋才会长。",
                "收成可以卖给我。我每七天来一次。",
            },
            opening.Lines);
        Assert.Equal(0, world.Count("hoe"));

        Assert.True(world.CompleteAutoDialogue(opening.Id));
        Assert.True(world.OpeningSeen);
        Assert.Equal(1, world.Count("hoe"));
        Assert.Equal(1, world.Count("watering_can"));
        Assert.Equal(5, world.Count("taro_seed"));
        Assert.Equal(0, world.Count("fishing_rod"));
        Assert.Null(world.TakeAutoDialogue());
        Assert.False(world.CompleteAutoDialogue(opening.Id));
        Assert.Equal(1, world.Count("hoe"));
        Assert.Equal(5, world.Count("taro_seed"));
    }

    [Fact]
    public void Farm_steps_before_opening_do_not_count()
    {
        var world = Fresh();
        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        Assert.True(world.Debug.GiveItem("hoe", 1));
        Assert.True(world.Debug.GiveItem("watering_can", 1));
        Assert.True(world.Debug.GiveItem("taro_seed", 1));
        Assert.True(world.SelectSlot(SlotOf(world, "hoe")).Ok);
        Assert.True(world.Till(new Cell(8, 8)).Ok);
        Assert.True(world.SelectSlot(SlotOf(world, "watering_can")).Ok);
        Assert.True(world.Water(new Cell(8, 8)).Ok);
        Assert.True(world.SelectSlot(SlotOf(world, "taro_seed")).Ok);
        Assert.True(world.Plant(new Cell(8, 8)).Ok);
        Assert.False(world.QuestTill);
        Assert.False(world.QuestPlant);
        Assert.False(world.QuestWater);

        FinishOpening(world);
        Assert.False(world.QuestTill);
        Assert.True(world.SelectSlot(SlotOf(world, "hoe")).Ok);
        Assert.True(world.Till(new Cell(9, 8)).Ok);
        Assert.True(world.QuestTill);
        Assert.False(world.QuestDone);
    }

    [Fact]
    public void Watering_bare_soil_counts_and_order_does_not_matter()
    {
        var bare = Fresh();
        FinishOpening(bare);
        DoFarm(bare);
        Assert.True(bare.QuestTill);
        Assert.True(bare.QuestPlant);
        Assert.True(bare.QuestWater);
        Assert.True(bare.QuestDone);

        var planted = Fresh();
        FinishOpening(planted);
        planted.SyncPose(new Pose(8.5f, 8.5f, 0f));
        Assert.True(planted.SelectSlot(SlotOf(planted, "hoe")).Ok);
        Assert.True(planted.Till(new Cell(8, 8)).Ok);
        Assert.True(planted.SelectSlot(SlotOf(planted, "taro_seed")).Ok);
        Assert.True(planted.Plant(new Cell(8, 8)).Ok);
        Assert.False(planted.QuestDone);
        Assert.True(planted.SelectSlot(SlotOf(planted, "watering_can")).Ok);
        Assert.True(planted.Water(new Cell(8, 8)).Ok);
        Assert.True(planted.QuestDone);
    }

    [Fact]
    public void Rod_dialogue_plays_immediately_when_the_merchant_is_here()
    {
        var world = Fresh();
        FinishOpening(world);
        DoFarm(world);
        Assert.Equal(RodGiftState.Ready, world.RodGift);
        Assert.Equal(0, world.Count("fishing_rod"));

        var rod = world.TakeAutoDialogue();
        Assert.NotNull(rod);
        Assert.Equal(SimWorld.RodDialogueId, rod!.Id);
        Assert.Equal(
            new[]
            {
                "地你已经会弄了。这根钓竿也给你。",
                "栈桥上可以钓鱼。鱼能吃，也能卖给我。",
            },
            rod.Lines);
        Assert.Equal(0, world.Count("fishing_rod"));
        Assert.True(world.CompleteAutoDialogue(rod.Id));
        Assert.Equal(1, world.Count("fishing_rod"));
        Assert.Equal(RodGiftState.Delivered, world.RodGift);
        Assert.Null(world.TakeAutoDialogue());
    }

    [Fact]
    public void Rod_dialogue_waits_for_the_next_merchant_morning()
    {
        var world = Fresh();
        FinishOpening(world);
        Assert.True(world.Debug.SleepNow().Ok);
        Assert.Equal(2, world.Day);
        Assert.False(world.MerchantPresent);
        DoFarm(world);
        Assert.Equal(RodGiftState.WaitMerchant, world.RodGift);
        Assert.Null(world.TakeAutoDialogue());

        for (var i = 0; i < 6; i++)
            Assert.True(world.Debug.SleepNow().Ok);
        Assert.Equal(8, world.Day);
        Assert.True(world.MerchantPresent);
        var rod = world.TakeAutoDialogue();
        Assert.Equal(SimWorld.RodDialogueId, rod?.Id);
    }

    [Fact]
    public void Full_bag_holds_the_rod_until_a_slot_opens()
    {
        var world = Fresh();
        FinishOpening(world);
        DoFarm(world);
        Assert.True(world.Debug.GiveItem("fruit", 1));
        Assert.True(world.Debug.GiveItem("fish", 1));
        Assert.True(world.Debug.GiveItem("taro", 1));
        Assert.False(world.Bag.HasEmptyInRange(0, world.Bag.Capacity));

        var rod = world.TakeAutoDialogue();
        Assert.Equal(SimWorld.RodDialogueId, rod?.Id);
        Assert.True(world.CompleteAutoDialogue(SimWorld.RodDialogueId));
        Assert.Equal(0, world.Count("fishing_rod"));
        Assert.Equal(RodGiftState.WaitSlot, world.RodGift);
        Assert.Null(world.TakeAutoDialogue());

        Assert.True(world.EatSlot(SlotOf(world, "fruit")).Ok);
        Assert.Equal(1, world.Count("fishing_rod"));
        Assert.Equal(RodGiftState.Delivered, world.RodGift);
        Assert.Null(world.TakeAutoDialogue());
    }

    [Fact]
    public void Owning_a_rod_cancels_the_extra_gift()
    {
        var world = Fresh();
        FinishOpening(world);
        Assert.True(world.Debug.GiveItem("fishing_rod", 1));
        DoFarm(world);
        Assert.True(world.CompleteAutoDialogue(SimWorld.RodDialogueId));
        Assert.Equal(1, world.Count("fishing_rod"));
        Assert.Equal(RodGiftState.Delivered, world.RodGift);
    }

    [Fact]
    public void Axe_is_sold_from_day_eight_when_gold_is_at_least_100()
    {
        var world = Fresh();
        FinishOpening(world);
        world.Debug.AddGold(100);
        world.SyncPose(new Pose(12.5f, 4.5f, 0f));
        Assert.DoesNotContain(world.ShopListings(), offer => offer.ItemId == "axe");
        Assert.False(world.Buy("axe", 1).Ok);

        world.Debug.JumpToNextMerchantDay();
        Assert.Equal(8, world.Day);
        Assert.True(world.MerchantPresent);
        var listed = Assert.Single(world.ShopListings(), offer => offer.ItemId == "axe");
        Assert.Equal(80, listed.Price);
        Assert.Equal("斧头", world.Catalog.Require("axe").Name);
        Assert.Equal(0, world.SellPrice("axe"));

        world.Debug.AddGold(-1);
        Assert.DoesNotContain(world.ShopListings(), offer => offer.ItemId == "axe");
        world.Debug.AddGold(1);
        Assert.True(world.Buy("axe", 1).Ok);
        Assert.Equal(20, world.Gold);
        Assert.Equal(1, world.Count("axe"));
        Assert.False(world.Sell("axe", 1).Ok);
        Assert.Equal(1, world.Count("axe"));
        Assert.DoesNotContain(world.ShopListings(), offer => offer.ItemId == "axe");

        world.Debug.AddGold(80);
        world.Debug.JumpToNextMerchantDay();
        Assert.Equal(15, world.Day);
        Assert.Contains(world.ShopListings(), offer => offer.ItemId == "axe" && offer.Price == 80);
    }

    [Fact]
    public void Axe_use_does_not_change_the_world()
    {
        var world = Fresh();
        FinishOpening(world);
        world.Debug.PresetAxeShop();
        world.SyncPose(new Pose(12.5f, 4.5f, 0f));
        Assert.True(world.AxeOffered);
        Assert.True(world.Buy("axe", 1).Ok);
        world.SyncPose(new Pose(1.5f, 1.5f, 0f));
        var stamina = world.Stamina;
        var minutes = world.TimeMinutes;
        Assert.Equal(Terrain.Tree, world.TerrainAt(new Cell(0, 0)));
        Assert.True(world.SelectSlot(SlotOf(world, "axe")).Ok);
        Assert.False(world.Till(new Cell(0, 0)).Ok);
        Assert.False(world.Water(new Cell(0, 0)).Ok);
        Assert.False(world.BeginFishing(new Cell(0, 0)).Ok);
        Assert.Equal(Terrain.Tree, world.TerrainAt(new Cell(0, 0)));
        Assert.Equal(stamina, world.Stamina);
        Assert.Equal(minutes, world.TimeMinutes);
    }

    [Fact]
    public void Pending_rod_survives_save_and_old_saves_skip_the_opening()
    {
        var world = Fresh();
        var opening = world.TakeAutoDialogue();
        Assert.NotNull(opening);
        var path = TempSave();
        Assert.True(world.Save(path).Ok);
        var loaded = SimWorld.TryLoad(path, ContentDir, out var failed);
        File.Delete(path);
        Assert.False(failed);
        Assert.False(loaded.OpeningSeen);
        Assert.Equal(0, loaded.Count("hoe"));
        Assert.Equal(opening!.Id, loaded.TakeAutoDialogue()?.Id);
        Assert.True(loaded.CompleteAutoDialogue(opening.Id));
        Assert.Equal(1, loaded.Count("hoe"));
        Assert.Equal(5, loaded.Count("taro_seed"));
        Assert.False(loaded.CompleteAutoDialogue(opening.Id));

        DoFarm(loaded);
        Assert.True(loaded.Debug.GiveItem("fruit", 1));
        Assert.True(loaded.Debug.GiveItem("fish", 1));
        Assert.True(loaded.Debug.GiveItem("taro", 1));
        Assert.True(loaded.CompleteAutoDialogue(SimWorld.RodDialogueId));
        Assert.Equal(RodGiftState.WaitSlot, loaded.RodGift);
        var pendingPath = TempSave();
        Assert.True(loaded.Save(pendingPath).Ok);
        var pending = SimWorld.TryLoad(pendingPath, ContentDir, out var pendingFailed);
        File.Delete(pendingPath);
        Assert.False(pendingFailed);
        Assert.Equal(0, pending.Count("fishing_rod"));
        Assert.Equal(RodGiftState.WaitSlot, pending.RodGift);
        Assert.Null(pending.TakeAutoDialogue());
        Assert.True(pending.EatSlot(SlotOf(pending, "fruit")).Ok);
        Assert.Equal(1, pending.Count("fishing_rod"));
        Assert.Equal(RodGiftState.Delivered, pending.RodGift);

        var legacyPath = TempSave();
        File.WriteAllText(legacyPath, """
            {
              "version": 2,
              "day": 3,
              "timeMinutes": 10,
              "stamina": 40,
              "gold": 15,
              "introSeen": false,
              "selectedSlot": 0,
              "poseX": 8.5,
              "poseZ": 8.5,
              "poseYaw": 0,
              "slots": [
                { "id": "hoe", "count": 1 },
                { "id": "watering_can", "count": 1 },
                null, null, null, null
              ],
              "cells": []
            }
            """);
        var legacy = SimWorld.TryLoad(legacyPath, ContentDir, out var legacyFailed);
        File.Delete(legacyPath);
        Assert.False(legacyFailed);
        Assert.Equal(3, legacy.Day);
        Assert.Equal(15, legacy.Gold);
        Assert.True(legacy.OpeningSeen);
        Assert.True(legacy.QuestDone);
        Assert.Equal(RodGiftState.Delivered, legacy.RodGift);
        Assert.Null(legacy.TakeAutoDialogue());
        Assert.Equal(1, legacy.Count("hoe"));
        Assert.Equal(0, legacy.Count("taro_seed"));
        Assert.Equal(0, legacy.Count("fishing_rod"));
    }

    [Fact]
    public void Debug_replay_and_quest_buttons_do_not_duplicate_gifts()
    {
        var world = Fresh();
        FinishOpening(world);
        Assert.Equal(1, world.Count("hoe"));
        world.Debug.ReplayOpening();
        var replay = world.TakeAutoDialogue();
        Assert.Equal(SimWorld.OpeningDialogueId, replay?.Id);
        Assert.Equal(4, replay!.Lines.Count);
        Assert.True(world.CompleteAutoDialogue(replay.Id));
        Assert.Equal(1, world.Count("hoe"));
        Assert.Equal(5, world.Count("taro_seed"));
        Assert.Null(world.TakeAutoDialogue());

        world.Debug.CompleteQuest();
        Assert.True(world.QuestDone);
        Assert.True(world.QuestTill && world.QuestPlant && world.QuestWater);
        Assert.Equal(SimWorld.RodDialogueId, world.TakeAutoDialogue()?.Id);
        Assert.True(world.CompleteAutoDialogue(SimWorld.RodDialogueId));
        Assert.Equal(1, world.Count("fishing_rod"));
        world.Debug.CompleteQuest();
        Assert.Equal(1, world.Count("fishing_rod"));

        world.Debug.ResetQuest();
        Assert.False(world.QuestDone);
        Assert.False(world.QuestTill);
        Assert.Equal(RodGiftState.Delivered, world.RodGift);
        Assert.Equal(1, world.Count("fishing_rod"));
        Assert.Null(world.TakeAutoDialogue());
    }

    private static void FinishOpening(SimWorld world)
    {
        var opening = world.TakeAutoDialogue();
        Assert.NotNull(opening);
        Assert.True(world.CompleteAutoDialogue(opening!.Id));
    }

    private static void DoFarm(SimWorld world)
    {
        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        Assert.True(world.SelectSlot(SlotOf(world, "hoe")).Ok);
        Assert.True(world.Till(new Cell(8, 8)).Ok);
        Assert.True(world.SelectSlot(SlotOf(world, "watering_can")).Ok);
        Assert.True(world.Water(new Cell(8, 8)).Ok);
        Assert.True(world.SelectSlot(SlotOf(world, "taro_seed")).Ok);
        Assert.True(world.Plant(new Cell(8, 8)).Ok);
    }

    private static int SlotOf(SimWorld world, string id)
    {
        for (var i = 0; i < world.Bag.Capacity; i++)
            if (world.Bag.Slot(i)?.Id == id)
                return i;
        return -1;
    }

    private static string TempSave() =>
        Path.Combine(Path.GetTempPath(), "fafagame-dialogue-" + Guid.NewGuid().ToString("N") + ".json");
}
