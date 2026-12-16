namespace Fafagame.Sim;

public enum RejectReason
{
    None,
    NotEnoughStamina,
    BadCell,
    MissingSeed,
    NoCrop,
    NotMature,
    MerchantAbsent,
    NotEnoughGold,
    MissingItem,
    InventoryFull,
    AlreadyFishing,
    DayEnded,
    SaveFailed,
}

public readonly record struct Cell(int X, int Y);

public readonly record struct Pose(float X, float Z, float Yaw);

public sealed class CommandResult
{
    public bool Ok { get; }
    public RejectReason Reason { get; }
    public IReadOnlyList<string> Lines { get; }
    public bool OpenShop { get; private set; }
    public string? TalkId { get; private set; }
    public bool Fainted { get; private set; }
    public bool FirstFaint { get; private set; }

    private CommandResult(bool ok, RejectReason reason, IReadOnlyList<string> lines)
    {
        Ok = ok;
        Reason = reason;
        Lines = lines;
    }

    public static CommandResult Success(IReadOnlyList<string>? lines = null) =>
        new(true, RejectReason.None, lines ?? Array.Empty<string>());

    public static CommandResult Fail(RejectReason reason) =>
        new(false, reason, Array.Empty<string>());

    public CommandResult WithTalk(string id, bool openShop)
    {
        TalkId = id;
        OpenShop = openShop;
        return this;
    }

    public CommandResult WithFaint(bool first)
    {
        Fainted = true;
        FirstFaint = first;
        return this;
    }
}
