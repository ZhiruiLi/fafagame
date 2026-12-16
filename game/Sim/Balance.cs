using System.Text.Json;

namespace Fafagame.Sim;

public sealed class Balance
{
    public int StaminaMax { get; set; }
    public double MinutesPerRealSecond { get; set; }
    public int DayMinutes { get; set; }
    public int TaroGrowthDays { get; set; }
    public int FruitRegrowDays { get; set; }
    public CostTable StaminaCost { get; set; } = new();
    public CostTable MinuteCost { get; set; } = new();

    public static Balance Load(string contentDir)
    {
        var json = File.ReadAllText(Path.Combine(contentDir, "balance.json"));
        return JsonSerializer.Deserialize<Balance>(json, JsonOptions.File) ?? throw new InvalidDataException("balance.json");
    }
}

public sealed class NamedText
{
    public string Hoe { get; set; } = "";
    public string Can { get; set; } = "";
    public string Rod { get; set; } = "";
    public string Hand { get; set; } = "";
    public string Fruit { get; set; } = "";
    public string Fish { get; set; } = "";
    public string TaroSeed { get; set; } = "";
    public string Taro { get; set; } = "";
}

public sealed class CostTable
{
    public int Till { get; set; }
    public int Plant { get; set; }
    public int Water { get; set; }
    public int Harvest { get; set; }
    public int Forage { get; set; }
    public int Fish { get; set; }
}

public sealed class FeedbackText
{
    public string Tilled { get; set; } = "";
    public string Planted { get; set; } = "";
    public string Watered { get; set; } = "";
    public string Harvested { get; set; } = "";
    public string Foraged { get; set; } = "";
    public string CastRod { get; set; } = "";
    public string FishCaught { get; set; } = "";
    public string FishMissed { get; set; } = "";
    public string Slept { get; set; } = "";
    public string Ate { get; set; } = "";
    public string BoughtSeed { get; set; } = "";
    public string Sold { get; set; } = "";
    public string OutOfRange { get; set; } = "";
    public string EnterTentToSleep { get; set; } = "";
    public string TillFirst { get; set; } = "";
    public string AlreadyWatered { get; set; } = "";
    public string CropNeedsWater { get; set; } = "";
    public string CropWatered { get; set; } = "";
    public string BushEmpty { get; set; } = "";
    public string UseRodToFish { get; set; } = "";
    public string FishAtPier { get; set; } = "";
}

public sealed class PromptText
{
    public string MerchantName { get; set; } = "";
    public string StaminaBar { get; set; } = "";
    public string BagButton { get; set; } = "";
    public string BagTitle { get; set; } = "";
    public string BagHotbarRow { get; set; } = "";
    public string BagExtraRow { get; set; } = "";
    public string BagLockedHint { get; set; } = "";
    public string BagEquipHeader { get; set; } = "";
    public string BagPackSlotEmpty { get; set; } = "";
    public string BagPackSlotTitle { get; set; } = "";
    public string BagCapacityPill { get; set; } = "";
    public string BagSort { get; set; } = "";
    public string BagControlsHint { get; set; } = "";
    public string HeldPrefix { get; set; } = "";
    public string EmptyHands { get; set; } = "";
    public string HeldEmptyHint { get; set; } = "";
    public string PackSlotTooltip { get; set; } = "";
    public string HintEat { get; set; } = "";
    public string HintEquip { get; set; } = "";
    public string HintUnequip { get; set; } = "";
    public string HintPlant { get; set; } = "";
    public string HintTool { get; set; } = "";
    public string PackUnequipBlocked { get; set; } = "";
    public string StaminaFull { get; set; } = "";
    public string NeedHoeHint { get; set; } = "";
    public string NeedSeedHint { get; set; } = "";
    public string EatInHand { get; set; } = "";
    public string EquipInHand { get; set; } = "";
    public string ShopTitle { get; set; } = "";
    public string ShopBuyHeader { get; set; } = "";
    public string ShopSellHeader { get; set; } = "";
    public string OwnedCount { get; set; } = "";
    public string UnitPrice { get; set; } = "";
    public string FruitDesc { get; set; } = "";
    public string FishDesc { get; set; } = "";
    public string SeedDesc { get; set; } = "";
    public string TaroDesc { get; set; } = "";
    public string BehaviorFood { get; set; } = "";
    public string BehaviorSell { get; set; } = "";
    public string BehaviorSeed { get; set; } = "";
    public string BehaviorTool { get; set; } = "";
    public string BehaviorWeapon { get; set; } = "";
    public string BehaviorPack { get; set; } = "";
    public string BadgeMerchantNew { get; set; } = "";
    public string BadgeMerchantOpen { get; set; } = "";
    public string BadgeTentRest { get; set; } = "";
    public string KeyUse { get; set; } = "";
    public string KeyClose { get; set; } = "";
    public string Sleep { get; set; } = "";
    public string EnterTent { get; set; } = "";
    public string LeaveTent { get; set; } = "";
    public string TalkMerchant { get; set; } = "";
    public string Forage { get; set; } = "";
    public string BushRegrow { get; set; } = "";
    public string Harvest { get; set; } = "";
    public string Till { get; set; } = "";
    public string Plant { get; set; } = "";
    public string Water { get; set; } = "";
    public string CropGrowing { get; set; } = "";
    public string Fish { get; set; } = "";
    public string ReelIn { get; set; } = "";
    public string WalkCloser { get; set; } = "";
}

public sealed class WelcomeText
{
    public string Title { get; set; } = "";
    public string Subtitle { get; set; } = "";
    public string Continue { get; set; } = "";
    public string NewGame { get; set; } = "";
    public string NoSave { get; set; } = "";
    public string ConfirmNew { get; set; } = "";
    public string Confirm { get; set; } = "";
    public string Back { get; set; } = "";
}

public sealed class GameText
{
    public List<string> Intro { get; set; } = new();
    public string MerchantReturn { get; set; } = "";
    public string FaintHint { get; set; } = "";
    public string Date { get; set; } = "";
    public List<string> Weekdays { get; set; } = new();
    public string Day { get; set; } = "";
    public string Time { get; set; } = "";
    public string Stamina { get; set; } = "";
    public string Gold { get; set; } = "";
    public string Eat { get; set; } = "";
    public string SellOne { get; set; } = "";
    public string SellAll { get; set; } = "";
    public string BuySeed { get; set; } = "";
    public string Continue { get; set; } = "";
    public string Close { get; set; } = "";
    public string Bite { get; set; } = "";
    public string Fishing { get; set; } = "";
    public string SaveFailed { get; set; } = "";
    public string LoadFailed { get; set; } = "";
    public WelcomeText Welcome { get; set; } = new();
    public NamedText Tools { get; set; } = new();
    public NamedText Items { get; set; } = new();
    public FeedbackText Feedback { get; set; } = new();
    public PromptText Prompts { get; set; } = new();
    public Dictionary<string, string> Reasons { get; set; } = new();

    public static GameText Load(string contentDir)
    {
        var json = File.ReadAllText(Path.Combine(contentDir, "strings.zh.json"));
        return JsonSerializer.Deserialize<GameText>(json, JsonOptions.File) ?? new GameText();
    }
}

public static class JsonOptions
{
    public static readonly JsonSerializerOptions File = new()
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        WriteIndented = true,
    };
}
