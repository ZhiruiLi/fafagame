using Godot;

namespace Fafagame.View.UI;

public partial class DialogueOverlay : Control
{
    public bool IsOpen => Visible;
    public event Action? ContinueRequested;

    private Label _speakerLabel = null!;
    private Label _bodyLabel = null!;
    private Label _stepLabel = null!;
    private Button _continueButton = null!;

    public override void _Ready()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        Visible = false;
        MouseFilter = MouseFilterEnum.Stop;

        var catcher = new ColorRect
        {
            AnchorRight = 1,
            AnchorBottom = 1,
            Color = new Color(0.12f, 0.08f, 0.06f, 0.24f),
            MouseFilter = MouseFilterEnum.Stop,
        };
        catcher.GuiInput += @event =>
        {
            if (@event is InputEventMouseButton mb && mb.Pressed && mb.ButtonIndex == MouseButton.Left)
                ContinueRequested?.Invoke();
        };
        AddChild(catcher);

        var card = new PanelContainer
        {
            AnchorLeft = 0.5f,
            AnchorRight = 0.5f,
            AnchorTop = 1,
            AnchorBottom = 1,
            OffsetLeft = -330,
            OffsetRight = 330,
            OffsetTop = -176,
            OffsetBottom = -28,
            MouseFilter = MouseFilterEnum.Stop,
        };
        card.AddThemeStyleboxOverride("panel", UiTheme.Card(UiTheme.Paper, UiTheme.Terracotta, 3, 20, 18, shadow: true));
        AddChild(card);

        var col = new VBoxContainer();
        col.AddThemeConstantOverride("separation", 10);
        card.AddChild(col);

        var topRow = new HBoxContainer();
        topRow.AddThemeConstantOverride("separation", 8);
        var speakerPill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        speakerPill.AddThemeStyleboxOverride("panel", UiTheme.Pill(UiTheme.SeaDeep, null, 0, 12, 4));
        var speakerInner = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        speakerInner.AddThemeConstantOverride("separation", 6);
        speakerInner.AddChild(new UiIcon(IconKind.Merchant, 20));
        _speakerLabel = UiTheme.MakeLabel("", 15, UiTheme.CreamText);
        speakerInner.AddChild(_speakerLabel);
        speakerPill.AddChild(speakerInner);
        topRow.AddChild(speakerPill);

        var spacer = new Control { SizeFlagsHorizontal = SizeFlags.ExpandFill, MouseFilter = MouseFilterEnum.Ignore };
        topRow.AddChild(spacer);

        _stepLabel = UiTheme.MakeLabel("", 14, UiTheme.InkMuted);
        topRow.AddChild(_stepLabel);
        col.AddChild(topRow);

        _bodyLabel = UiTheme.MakeLabel("", 20, UiTheme.Ink);
        _bodyLabel.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _bodyLabel.CustomMinimumSize = new Vector2(610, 50);
        col.AddChild(_bodyLabel);

        var bottomRow = new HBoxContainer { Alignment = BoxContainer.AlignmentMode.End };
        bottomRow.AddThemeConstantOverride("separation", 8);
        bottomRow.AddChild(UiTheme.MakeKeycap("E", dark: true, fontSize: 13));
        _continueButton = UiTheme.MakeButton("", primary: true, fontSize: 16);
        _continueButton.CustomMinimumSize = new Vector2(128, 36);
        _continueButton.Pressed += () => ContinueRequested?.Invoke();
        bottomRow.AddChild(_continueButton);
        col.AddChild(bottomRow);
    }

    public void ShowLine(string speaker, IReadOnlyList<string> lines, int index, string continueText)
    {
        _speakerLabel.Text = speaker;
        _bodyLabel.Text = lines[index];
        var dots = new char[lines.Count * 2 - 1];
        for (var i = 0; i < lines.Count; i++)
        {
            dots[i * 2] = i == index ? '●' : '○';
            if (i < lines.Count - 1) dots[i * 2 + 1] = ' ';
        }
        _stepLabel.Text = $"{new string(dots)}   {index + 1} / {lines.Count}";
        _continueButton.Text = continueText;
        Visible = true;
    }

    public void HideOverlay() => Visible = false;
}
