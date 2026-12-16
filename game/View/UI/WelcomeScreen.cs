using Fafagame.Sim;
using Godot;

namespace Fafagame.View.UI;

public partial class WelcomeScreen : CanvasLayer
{
    private WelcomeText _text = new();
    private bool _hasSave;
    private bool _confirming;
    private Action? _onContinue;
    private Action? _onNewGame;
    private VBoxContainer _choices = null!;
    private VBoxContainer _confirm = null!;

    public override void _Ready()
    {
        Layer = 30;
        var root = new Control
        {
            AnchorRight = 1,
            AnchorBottom = 1,
            MouseFilter = Control.MouseFilterEnum.Stop,
        };
        AddChild(root);

        var dim = new ColorRect
        {
            Color = new Color("#14242AE6"),
            AnchorRight = 1,
            AnchorBottom = 1,
            MouseFilter = Control.MouseFilterEnum.Stop,
        };
        root.AddChild(dim);

        var center = new CenterContainer
        {
            AnchorRight = 1,
            AnchorBottom = 1,
            MouseFilter = Control.MouseFilterEnum.Ignore,
        };
        root.AddChild(center);

        var panel = new PanelContainer
        {
            CustomMinimumSize = new Vector2(440, 0),
            MouseFilter = Control.MouseFilterEnum.Stop,
        };
        panel.AddThemeStyleboxOverride("panel", UiTheme.Window());
        center.AddChild(panel);

        var column = new VBoxContainer();
        column.AddThemeConstantOverride("separation", 16);
        panel.AddChild(column);

        var title = UiTheme.MakeLabel("", 32, UiTheme.Ink, HorizontalAlignment.Center);
        title.Name = "Title";
        column.AddChild(title);

        var subtitle = UiTheme.MakeLabel("", 15, UiTheme.InkMuted, HorizontalAlignment.Center);
        subtitle.Name = "Subtitle";
        subtitle.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        column.AddChild(subtitle);

        var rule = new ColorRect
        {
            Color = UiTheme.WoodBorder,
            CustomMinimumSize = new Vector2(0, 2),
            SizeFlagsHorizontal = Control.SizeFlags.ExpandFill,
            MouseFilter = Control.MouseFilterEnum.Ignore,
        };
        column.AddChild(rule);

        _choices = new VBoxContainer { Name = "Choices" };
        _choices.AddThemeConstantOverride("separation", 10);
        column.AddChild(_choices);

        _confirm = new VBoxContainer { Name = "Confirm", Visible = false };
        _confirm.AddThemeConstantOverride("separation", 10);
        column.AddChild(_confirm);
    }

    public void Present(WelcomeText text, bool hasSave, Action onContinue, Action onNewGame)
    {
        _text = text;
        _hasSave = hasSave;
        _onContinue = onContinue;
        _onNewGame = onNewGame;
        if (FindChild("Title", true, false) is Label title)
            title.Text = text.Title;
        if (FindChild("Subtitle", true, false) is Label subtitle)
            subtitle.Text = text.Subtitle;
        BuildChoices();
        BuildConfirm();
        ShowChoices();
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (@event is not InputEventKey key || !key.Pressed || key.Echo || key.Keycode != Key.Escape || !_confirming)
            return;
        ShowChoices();
        GetViewport().SetInputAsHandled();
    }

    private void BuildChoices()
    {
        var continueButton = MakeChoice(_text.Continue, primary: _hasSave);
        continueButton.Disabled = !_hasSave;
        continueButton.Pressed += () => Callable.From(() => _onContinue?.Invoke()).CallDeferred();
        _choices.AddChild(continueButton);

        if (!_hasSave)
            _choices.AddChild(UiTheme.MakeLabel(_text.NoSave, 14, UiTheme.InkMuted, HorizontalAlignment.Center));

        var newGame = MakeChoice(_text.NewGame, primary: !_hasSave);
        newGame.Pressed += OnNewGamePressed;
        _choices.AddChild(newGame);
    }

    private void BuildConfirm()
    {
        var warning = UiTheme.MakeLabel(_text.ConfirmNew, 16, UiTheme.Ink, HorizontalAlignment.Center);
        warning.AutowrapMode = TextServer.AutowrapMode.WordSmart;
        _confirm.AddChild(warning);

        var confirm = MakeChoice(_text.Confirm, primary: true);
        confirm.Pressed += () => Callable.From(() => _onNewGame?.Invoke()).CallDeferred();
        _confirm.AddChild(confirm);

        var back = MakeChoice(_text.Back, primary: false);
        back.Pressed += ShowChoices;
        _confirm.AddChild(back);
    }

    private void ShowChoices()
    {
        _confirming = false;
        _choices.Visible = true;
        _confirm.Visible = false;
    }

    private void OnNewGamePressed()
    {
        if (_hasSave)
            ShowConfirm();
        else
            Callable.From(() => _onNewGame?.Invoke()).CallDeferred();
    }

    private void ShowConfirm()
    {
        _confirming = true;
        _choices.Visible = false;
        _confirm.Visible = true;
    }

    private static Button MakeChoice(string text, bool primary)
    {
        var button = UiTheme.MakeButton(text, primary, 18);
        button.CustomMinimumSize = new Vector2(0, 48);
        button.SizeFlagsHorizontal = Control.SizeFlags.ExpandFill;
        return button;
    }
}
