namespace Fafagame.Sim;

public enum ItemId
{
    Fruit,
    Fish,
    TaroSeed,
    Taro,
}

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
}
