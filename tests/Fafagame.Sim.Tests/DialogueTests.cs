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
                "收成可以卖给我。",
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
    public void Merchant_talk_follows_the_missing_step_and_then_the_rod()
    {
        var world = Fresh();
        FinishOpening(world);
        Assert.Equal(0, world.Weekday);
        Assert.Equal("星期日", world.WeekdayLabel);
        Assert.False(world.DateVisible);
        Assert.Null(world.TakeAutoDialogue());

        var till = TalkAtBoat(world);
        Assert.Equal(SimWorld.HintTillDialogueId, till.TalkId);
        Assert.False(till.OpenShop);
        Assert.Equal("先把地锄开，再种下种子，然后浇上水。", Assert.Single(till.Lines));
        Assert.True(world.CompleteMerchantTalk(till.TalkId!));

        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        Assert.True(world.SelectSlot(SlotOf(world, "hoe")).Ok);
        Assert.True(world.Till(new Cell(8, 8)).Ok);
        Assert.True(world.SelectSlot(SlotOf(world, "watering_can")).Ok);
        Assert.True(world.Water(new Cell(8, 8)).Ok);
        var planted = TalkAtBoat(world);
        Assert.Equal(SimWorld.HintPlantDialogueId, planted.TalkId);
        Assert.False(planted.OpenShop);
        Assert.Equal("地锄开了。把种子埋进去，再浇上水。", Assert.Single(planted.Lines));

        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        Assert.True(world.SelectSlot(SlotOf(world, "taro_seed")).Ok);
        Assert.True(world.Plant(new Cell(8, 8)).Ok);
        var rod = TalkAtBoat(world);
        Assert.Equal(SimWorld.RodDialogueId, rod.TalkId);
        Assert.False(rod.OpenShop);
        Assert.Equal(
            new[]
            {
                "地你已经会弄了。这根钓竿也给你。",
                "栈桥上可以钓鱼。鱼能吃，也能卖给我。",
            },
            rod.Lines);
        Assert.Equal(0, world.Count("fishing_rod"));
        Assert.False(world.DateVisible);
        Assert.True(world.CompleteMerchantTalk(rod.TalkId!));
        Assert.Equal(1, world.Count("fishing_rod"));
        Assert.True(world.DateVisible);
        Assert.Equal("星期日", world.WeekdayLabel);
        Assert.Null(world.TakeAutoDialogue());

        var rest = TalkAtBoat(world);
        Assert.Equal(SimWorld.RestDialogueId, rest.TalkId);
        Assert.False(rest.OpenShop);
        Assert.Equal("我每个星期日来。", rest.Lines[1]);
        Assert.True(world.CompleteMerchantTalk(rest.TalkId!));

        var shop = TalkAtBoat(world);
        Assert.Equal(SimWorld.ShopDialogueId, shop.TalkId);
        Assert.True(shop.OpenShop);
        Assert.Equal("要买卖什么，直接说。", Assert.Single(shop.Lines));
    }

    [Fact]
    public void Planted_crop_without_water_asks_for_water()
    {
        var world = Fresh();
        FinishOpening(world);
        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        Assert.True(world.SelectSlot(SlotOf(world, "hoe")).Ok);
        Assert.True(world.Till(new Cell(8, 8)).Ok);
        Assert.True(world.SelectSlot(SlotOf(world, "taro_seed")).Ok);
        Assert.True(world.Plant(new Cell(8, 8)).Ok);
        var talk = TalkAtBoat(world);
        Assert.Equal(SimWorld.HintWaterDialogueId, talk.TalkId);
        Assert.Equal("种子埋下了。浇上水，它才会长。", Assert.Single(talk.Lines));
        Assert.False(talk.OpenShop);
    }

    [Fact]
    public void Opening_stay_keeps_the_boat_until_the_morning_after_the_rest_talk()
    {
        var world = Fresh();
        FinishOpening(world);
        Assert.True(world.Debug.SleepNow().Ok);
        Assert.Equal(2, world.Day);
        Assert.Equal("星期一", world.WeekdayLabel);
        Assert.False(world.DateVisible);
        Assert.True(world.MerchantPresent);
        Assert.True(world.Indoors);

        DoFarm(world);
        var rod = TalkAtBoat(world);
        Assert.True(world.CompleteMerchantTalk(rod.TalkId!));
        Assert.True(world.DateVisible);
        Assert.True(world.MerchantPresent);
        var rest = TalkAtBoat(world);
        Assert.True(world.CompleteMerchantTalk(rest.TalkId!));
        Assert.True(world.Debug.SleepNow().Ok);
        Assert.Equal(3, world.Day);
        Assert.Equal("星期二", world.WeekdayLabel);
        Assert.False(world.MerchantPresent);

        world.Debug.JumpToNextMerchantDay();
        Assert.Equal(8, world.Day);
        Assert.Equal("星期日", world.WeekdayLabel);
        Assert.True(world.MerchantPresent);
    }

    [Fact]
    public void Fainting_wakes_in_bed_and_the_hint_shows_once()
    {
        var world = Fresh();
        FinishOpening(world);
        var gold = world.Gold;
        world.SyncPose(new Pose(8.5f, 8.5f, 0f));
        world.Debug.SetStamina(8);
        Assert.True(world.SelectSlot(SlotOf(world, "hoe")).Ok);
        var faint = world.Till(new Cell(8, 8));
        Assert.True(faint.Ok);
        Assert.True(faint.Fainted);
        Assert.True(faint.FirstFaint);
        Assert.True(world.IsTilled(new Cell(8, 8)));
        Assert.Equal(2, world.Day);
        Assert.Equal(100, world.Stamina);
        Assert.Equal(gold, world.Gold);
        Assert.True(world.Indoors);
        Assert.True(world.FaintHintSeen);
        Assert.False(world.DateVisible);

        world.Debug.SetStamina(7);
        var blocked = world.Till(new Cell(9, 8));
        Assert.False(blocked.Ok);
        Assert.False(blocked.Fainted);
        Assert.Equal(2, world.Day);
        Assert.False(world.IsTilled(new Cell(9, 8)));

        world.Debug.SetStamina(8);
        var again = world.Till(new Cell(9, 8));
        Assert.True(again.Ok);
        Assert.True(again.Fainted);
        Assert.False(again.FirstFaint);
    }

    [Fact]
    public void Reserved_slot_keeps_room_for_the_rod()
    {
        var world = Fresh();
        FinishOpening(world);
        DoFarm(world);
        Assert.True(world.Debug.GiveItem("fruit", 1));
        Assert.True(world.Debug.GiveItem("fish", 1));
        Assert.False(world.Debug.GiveItem("taro", 1));
        Assert.Equal(0, world.Count("taro"));

        var rod = TalkAtBoat(world);
        Assert.True(world.CompleteMerchantTalk(rod.TalkId!));
        Assert.Equal(1, world.Count("fishing_rod"));
        Assert.False(world.Debug.GiveItem("taro", 1));
        Assert.True(world.EatSlot(SlotOf(world, "fruit")).Ok);
        Assert.True(world.Debug.GiveItem("taro", 1));
        Assert.Equal(1, world.Count("taro"));
    }

    [Fact]
    public void Owning_a_rod_cancels_the_extra_gift()
    {
        var world = Fresh();
        FinishOpening(world);
        Assert.True(world.Debug.GiveItem("fishing_rod", 1));
        DoFarm(world);
        var rod = TalkAtBoat(world);
        Assert.Equal(SimWorld.RodDialogueId, rod.TalkId);
        Assert.True(world.CompleteMerchantTalk(rod.TalkId!));
        Assert.Equal(1, world.Count("fishing_rod"));
        Assert.Equal(RodGiftState.Delivered, world.RodGift);
        Assert.True(world.DateVisible);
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
        loaded.Debug.SetIndoors(true);
        var rod = TalkAtBoat(loaded);
        Assert.True(loaded.CompleteMerchantTalk(rod.TalkId!));
        Assert.True(loaded.DateVisible);
        Assert.False(loaded.RestTold);
        var pendingPath = TempSave();
        Assert.True(loaded.Save(pendingPath).Ok);
        var pending = SimWorld.TryLoad(pendingPath, ContentDir, out var pendingFailed);
        File.Delete(pendingPath);
        Assert.False(pendingFailed);
        Assert.Equal(1, pending.Count("fishing_rod"));
        Assert.Equal(RodGiftState.Delivered, pending.RodGift);
        Assert.True(pending.DateVisible);
        Assert.False(pending.RestTold);
        Assert.True(pending.OpeningStay);
        Assert.True(pending.Indoors);
        Assert.Equal(SimWorld.RestDialogueId, TalkAtBoat(pending).TalkId);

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
        Assert.True(legacy.DateVisible);
        Assert.True(legacy.RestTold);
        Assert.False(legacy.OpeningStay);
        Assert.False(legacy.FaintHintSeen);
        Assert.False(legacy.Indoors);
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
        Assert.Null(world.TakeAutoDialogue());
        Assert.Equal(SimWorld.RodDialogueId, TalkAtBoat(world).TalkId);
        Assert.True(world.CompleteMerchantTalk(SimWorld.RodDialogueId));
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

    private static CommandResult TalkAtBoat(SimWorld world)
    {
        world.SyncPose(new Pose(12.5f, 4.5f, 0f));
        var talk = world.Talk(SimWorld.BoatCell);
        Assert.True(talk.Ok);
        return talk;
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
