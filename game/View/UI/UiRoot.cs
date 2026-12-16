using Fafagame.Sim;
using Godot;

namespace Fafagame.View.UI;

/// <summary>
/// Layered UI root with strict Z-ordering and modal/dialog mutual exclusion:
///   0. WorldIndicatorLayer  (3D-projected badges & floating popups, non-blocking)
///   1. HudView              (day, time, gold, stamina, hotbar)
///   2. ModalLayer           (single-active modal mutex: Bag OR Shop, with click-shield backdrop)
///   3. DialogueOverlay      (top-priority narrative dialog, supersedes modals)
///   4. ToastQueue           (save and load failures only)
/// </summary>
public partial class UiRoot : CanvasLayer
{
    public WorldIndicatorLayer Indicators { get; } = new();
    public HudView Hud { get; } = new();
    public ModalLayer Modals { get; } = new();
    public DialogueOverlay Dialogue { get; } = new();
    public ItemTooltipOverlay Tooltips { get; } = new();
    public ToastQueue Toasts { get; } = new();

    public bool IsDialogueOpen => Dialogue.IsOpen;
    public bool IsBlockingWorld => Dialogue.IsOpen || Modals.Active != ModalKind.None;

    private IReadOnlyList<string> _dialogueLines = Array.Empty<string>();
    private int _dialogueIndex;
    private string _speaker = "";
    private string _continueText = "";
    public event Action? DialogueFinished;

    public override void _Ready()
    {
        Layer = 10;
        AddChild(Indicators);
        AddChild(Hud);
        AddChild(Modals);
        AddChild(Dialogue);
        AddChild(Tooltips);
        AddChild(Toasts);

        Hud.BindTooltip(Tooltips);
        Modals.BindTooltip(Tooltips);
        Dialogue.ContinueRequested += AdvanceDialogue;
    }

    public void StartDialogue(string speaker, IReadOnlyList<string> lines, string continueText)
    {
        if (lines.Count == 0) return;
        Modals.Close();
        _speaker = speaker;
        _dialogueLines = lines;
        _dialogueIndex = 0;
        _continueText = continueText;
        Dialogue.ShowLine(_speaker, _dialogueLines, 0, _continueText);
    }

    public void AdvanceDialogue()
    {
        if (!Dialogue.IsOpen) return;
        _dialogueIndex++;
        if (_dialogueIndex < _dialogueLines.Count)
        {
            Dialogue.ShowLine(_speaker, _dialogueLines, _dialogueIndex, _continueText);
            return;
        }
        Dialogue.HideOverlay();
        _dialogueLines = Array.Empty<string>();
        DialogueFinished?.Invoke();
    }

    public void ToggleBag(SimWorld world)
    {
        if (Dialogue.IsOpen) return;
        Modals.ToggleBag(world);
    }

    public void OpenShop(SimWorld world)
    {
        Dialogue.HideOverlay();
        _dialogueLines = Array.Empty<string>();
        Modals.OpenShop(world);
    }

    public bool HandleEscape()
    {
        if (Dialogue.IsOpen)
        {
            AdvanceDialogue();
            return true;
        }
        return Modals.Close();
    }
}
