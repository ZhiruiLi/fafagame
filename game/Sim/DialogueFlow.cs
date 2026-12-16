using System.Text.Json;

namespace Fafagame.Sim;

public enum RodGiftState
{
    Inactive,
    Ready,
    WaitMerchant,
    WaitSlot,
    Delivered,
}

public readonly record struct ShopOffer(string ItemId, int Price);

public sealed record AutoDialogue(string Id, IReadOnlyList<string> Lines);

public sealed partial class SimWorld
{
    public const string OpeningDialogueId = "opening";
    public const string RodDialogueId = "rod";
    public const string HintTillDialogueId = "hint_till";
    public const string HintPlantDialogueId = "hint_plant";
    public const string HintWaterDialogueId = "hint_water";
    public const string RestDialogueId = "rest";
    public const string ShopDialogueId = "shop";

    private DialogueBook _dialogues = DialogueBook.Empty;
    private bool _replayOpening;
    private bool _questTill;
    private bool _questPlant;
    private bool _questWater;
    private bool _questDone;
    private RodGiftState _rod = RodGiftState.Inactive;
    private bool _deliveringRod;
    private bool _restTold;
    private bool _openingStay = true;
    private bool _faintHintSeen;
    private bool _indoors;

    public bool QuestTill => _questTill;
    public bool QuestPlant => _questPlant;
    public bool QuestWater => _questWater;
    public bool QuestDone => _questDone;
    public RodGiftState RodGift => _rod;
    public bool RestTold => _restTold;
    public bool OpeningStay => _openingStay;
    public bool FaintHintSeen => _faintHintSeen;
    public bool Indoors => _indoors;
    public bool DateVisible => _rod == RodGiftState.Delivered;
    public int Weekday => (Day - 1) % 7;
    public string WeekdayLabel =>
        _text.Weekdays.Count == 7 ? _text.Weekdays[Weekday] : "";
    public bool AxeOffered => MerchantPresent && Day >= 8 && Gold >= 100;

    internal void BindDialogues(DialogueBook book) => _dialogues = book;

    public AutoDialogue? TakeAutoDialogue()
    {
        if (_replayOpening || !OpeningSeen)
            return Script(OpeningDialogueId);
        return null;
    }

    public bool CompleteAutoDialogue(string id)
    {
        var pending = TakeAutoDialogue();
        if (pending == null || pending.Id != id) return false;
        if (id == OpeningDialogueId)
        {
            if (_replayOpening)
            {
                _replayOpening = false;
                Touch();
                return true;
            }

            foreach (var action in _dialogues.Find(OpeningDialogueId).OnComplete)
            {
                if (action.Type == "give" && action.Count > 0)
                    Give(action.Id, action.Count);
            }

            OpeningSeen = true;
            Touch();
            return true;
        }

        return false;
    }

    public bool CompleteMerchantTalk(string id)
    {
        var pending = SelectMerchantTalk();
        if (pending.Id != id) return false;
        if (id == RodDialogueId)
        {
            if (Count("fishing_rod") == 0 && !Give("fishing_rod", 1))
                return false;
            _rod = RodGiftState.Delivered;
            Touch();
            return true;
        }

        if (id == RestDialogueId)
        {
            _restTold = true;
            Touch();
            return true;
        }

        Touch();
        return true;
    }

    public IReadOnlyList<ShopOffer> ShopListings()
    {
        var offers = new List<ShopOffer>();
        foreach (var def in _catalog.Items)
        {
            if (!def.TryGet<BuyableBehavior>(out var buy)) continue;
            if (def.Id == "axe" && !AxeOffered) continue;
            offers.Add(new ShopOffer(def.Id, buy.Price));
        }

        return offers;
    }

    internal void ReadQuest(SaveDto dto)
    {
        if (dto.Version < 3)
        {
            OpeningSeen = true;
            _questTill = _questPlant = _questWater = _questDone = true;
            _rod = RodGiftState.Delivered;
            _restTold = true;
            _openingStay = false;
            _faintHintSeen = false;
            _indoors = false;
            _replayOpening = false;
            return;
        }

        CopyQuest(dto);
        if (dto.Version < 4)
        {
            if (_rod != RodGiftState.Delivered)
                _rod = RodGiftState.Inactive;
            _restTold = _rod == RodGiftState.Delivered;
            _openingStay = !_restTold;
            _faintHintSeen = false;
            _indoors = false;
        }

        SettleRodAfterDayChange();
    }

    internal void WriteQuest(SaveDto dto)
    {
        dto.OpeningSeen = OpeningSeen;
        dto.IntroSeen = OpeningSeen;
        dto.QuestTill = _questTill;
        dto.QuestPlant = _questPlant;
        dto.QuestWater = _questWater;
        dto.QuestDone = _questDone;
        dto.RodGift = WriteRod(_rod);
        dto.RestTold = _restTold;
        dto.OpeningStay = _openingStay;
        dto.FaintHintSeen = _faintHintSeen;
        dto.Indoors = _indoors;
    }

    internal void ApplyQuest(SaveDto dto)
    {
        CopyQuest(dto);
        SettleRodAfterDayChange();
    }

    internal void NormalizeMorningRod(SaveDto next)
    {
        if (next.RodGift == "ready" && (next.Day - 1) % 7 != 0)
            next.RodGift = "waitMerchant";
    }

    internal void DebugSetOpeningSeen(bool value)
    {
        OpeningSeen = value;
        _replayOpening = false;
        Touch();
    }

    internal void DebugSetQuestTill(bool value) => SetFarmFlag(ref _questTill, value);
    internal void DebugSetQuestPlant(bool value) => SetFarmFlag(ref _questPlant, value);
    internal void DebugSetQuestWater(bool value) => SetFarmFlag(ref _questWater, value);

    internal void DebugSetQuestDone(bool value)
    {
        if (value)
            _questTill = _questPlant = _questWater = _questDone = true;
        else
        {
            _questTill = _questPlant = _questWater = _questDone = false;
            if (_rod != RodGiftState.Delivered)
                _rod = RodGiftState.Inactive;
        }

        Touch();
    }

    internal void DebugSetRodGift(RodGiftState state)
    {
        _rod = state;
        Touch();
    }

    internal void DebugReplayOpening()
    {
        if (!OpeningSeen) return;
        _replayOpening = true;
        Touch();
    }

    internal void DebugCompleteQuest() => DebugSetQuestDone(true);

    internal void DebugResetQuest() => DebugSetQuestDone(false);

    internal void DebugPresetAxeShop()
    {
        Day = 8;
        Gold = 100;
        TimeMinutes = 0;
        _minuteFraction = 0;
        Touch();
    }

    private AutoDialogue Script(string id)
    {
        var script = _dialogues.Find(id);
        return new AutoDialogue(script.Id, script.Lines);
    }

    private void NoteFarm(FarmStep step)
    {
        if (!OpeningSeen || _questDone) return;
        switch (step)
        {
            case FarmStep.Till when !_questTill:
                _questTill = true;
                break;
            case FarmStep.Plant when !_questPlant:
                _questPlant = true;
                break;
            case FarmStep.Water when !_questWater:
                _questWater = true;
                break;
            default:
                return;
        }

        if (_questTill && _questPlant && _questWater)
            _questDone = true;
    }

    private void SetFarmFlag(ref bool flag, bool value)
    {
        flag = value;
        var done = _questTill && _questPlant && _questWater;
        if (done && !_questDone)
            _questDone = true;
        else if (!done && _questDone)
        {
            _questDone = false;
            if (_rod is RodGiftState.Ready or RodGiftState.WaitMerchant)
                _rod = RodGiftState.Inactive;
        }

        Touch();
    }

    private void SettleRodAfterDayChange()
    {
        if (_rod == RodGiftState.Ready && !MerchantPresent)
            _rod = RodGiftState.WaitMerchant;
    }

    private void TryDeliverPendingRod()
    {
        if (_deliveringRod || _rod != RodGiftState.WaitSlot) return;
        _deliveringRod = true;
        if (Count("fishing_rod") > 0)
            _rod = RodGiftState.Delivered;
        else if (Give("fishing_rod", 1))
            _rod = RodGiftState.Delivered;
        _deliveringRod = false;
    }

    private void CopyQuest(SaveDto dto)
    {
        OpeningSeen = dto.OpeningSeen;
        _questTill = dto.QuestTill;
        _questPlant = dto.QuestPlant;
        _questWater = dto.QuestWater;
        _questDone = dto.QuestDone;
        _rod = ParseRod(dto.RodGift);
        _restTold = dto.RestTold;
        _openingStay = dto.OpeningStay;
        _faintHintSeen = dto.FaintHintSeen;
        _indoors = dto.Indoors;
        _replayOpening = false;
    }

    private AutoDialogue SelectMerchantTalk()
    {
        if (_rod != RodGiftState.Delivered)
        {
            if (!_questTill) return Script(HintTillDialogueId);
            if (!_questPlant) return Script(HintPlantDialogueId);
            if (!_questWater) return Script(HintWaterDialogueId);
            return Script(RodDialogueId);
        }

        if (!_restTold) return Script(RestDialogueId);
        return Script(ShopDialogueId);
    }

    internal CommandResult FinishFaint()
    {
        var first = !_faintHintSeen;
        _faintHintSeen = true;
        if (!CommitMorning())
        {
            if (first) _faintHintSeen = false;
            return Reject(RejectReason.SaveFailed);
        }

        return CommandResult.Success().WithFaint(first);
    }

    internal void DebugSetRestTold(bool value)
    {
        _restTold = value;
        Touch();
    }

    internal void DebugSetFaintHintSeen(bool value)
    {
        _faintHintSeen = value;
        Touch();
    }

    internal void DebugSetOpeningStay(bool value)
    {
        _openingStay = value;
        Touch();
    }

    internal void DebugSetIndoors(bool value)
    {
        _indoors = value;
        Touch();
    }

    private static RodGiftState ParseRod(string? value) => value switch
    {
        "ready" => RodGiftState.Ready,
        "waitMerchant" => RodGiftState.WaitMerchant,
        "waitSlot" => RodGiftState.WaitSlot,
        "delivered" => RodGiftState.Delivered,
        _ => RodGiftState.Inactive,
    };

    private static string WriteRod(RodGiftState state) => state switch
    {
        RodGiftState.Ready => "ready",
        RodGiftState.WaitMerchant => "waitMerchant",
        RodGiftState.WaitSlot => "waitSlot",
        RodGiftState.Delivered => "delivered",
        _ => "inactive",
    };

    private enum FarmStep
    {
        Till,
        Plant,
        Water,
    }
}

internal sealed class DialogueBook
{
    public static readonly DialogueBook Empty = new(new Dictionary<string, DialogueScript>());

    private readonly Dictionary<string, DialogueScript> _byId;

    private DialogueBook(Dictionary<string, DialogueScript> byId) => _byId = byId;

    public DialogueScript Find(string id) =>
        _byId.TryGetValue(id, out var script)
            ? script
            : new DialogueScript(id, Array.Empty<string>(), Array.Empty<DialogueAction>());

    public static DialogueBook Load(string contentDir)
    {
        var json = File.ReadAllText(Path.Combine(contentDir, "dialogues.json"));
        var file = JsonSerializer.Deserialize<DialogueFile>(json, JsonOptions.File) ?? new DialogueFile();
        var map = new Dictionary<string, DialogueScript>(StringComparer.Ordinal);
        foreach (var entry in file.Dialogues)
            map[entry.Id] = new DialogueScript(entry.Id, entry.Lines, entry.OnComplete);
        foreach (var id in new[]
        {
            SimWorld.OpeningDialogueId,
            SimWorld.HintTillDialogueId,
            SimWorld.HintPlantDialogueId,
            SimWorld.HintWaterDialogueId,
            SimWorld.RodDialogueId,
            SimWorld.RestDialogueId,
            SimWorld.ShopDialogueId,
        })
        {
            if (!map.ContainsKey(id)) throw new InvalidDataException("dialogues");
        }
        return new DialogueBook(map);
    }
}

internal sealed record DialogueScript(string Id, IReadOnlyList<string> Lines, IReadOnlyList<DialogueAction> OnComplete);

internal sealed class DialogueFile
{
    public List<DialogueEntry> Dialogues { get; set; } = new();
}

internal sealed class DialogueEntry
{
    public string Id { get; set; } = "";
    public List<string> Lines { get; set; } = new();
    public List<DialogueAction> OnComplete { get; set; } = new();
}

internal sealed class DialogueAction
{
    public string Type { get; set; } = "";
    public string Id { get; set; } = "";
    public int Count { get; set; }
}
