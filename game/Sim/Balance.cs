using System.Text.Json;

namespace Fafagame.Sim;

public sealed class Balance
{
    public int StaminaMax { get; set; }
    public double MinutesPerRealSecond { get; set; }
    public int DayMinutes { get; set; }
    public int FruitHeal { get; set; }
    public int FishHeal { get; set; }
    public int SeedPrice { get; set; }
    public int StartingSeeds { get; set; }
    public int TaroGrowthDays { get; set; }
    public int FruitRegrowDays { get; set; }
    public PriceTable Sell { get; set; } = new();
    public CostTable StaminaCost { get; set; } = new();
    public CostTable MinuteCost { get; set; } = new();

    public static Balance Load(string contentDir)
    {
        var json = File.ReadAllText(Path.Combine(contentDir, "balance.json"));
        return JsonSerializer.Deserialize<Balance>(json, JsonOptions.File) ?? throw new InvalidDataException("balance.json");
    }
}

public sealed class PriceTable
{
    public int Fruit { get; set; }
    public int Fish { get; set; }
    public int Taro { get; set; }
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

public sealed class GameText
{
    public List<string> Intro { get; set; } = new();
    public string MerchantReturn { get; set; } = "";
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
    public NamedText Tools { get; set; } = new();
    public NamedText Items { get; set; } = new();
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
