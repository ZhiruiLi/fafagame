using Godot;

namespace Fafagame.View.UI;

public partial class ToastQueue : Control
{
    private readonly VBoxContainer _stack = new();
    private readonly List<ToastEntry> _entries = new();

    public override void _Ready()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        MouseFilter = MouseFilterEnum.Ignore;

        _stack.AnchorLeft = 0.5f;
        _stack.AnchorRight = 0.5f;
        _stack.OffsetLeft = -240;
        _stack.OffsetRight = 240;
        _stack.OffsetTop = 18;
        _stack.OffsetBottom = 180;
        _stack.MouseFilter = MouseFilterEnum.Ignore;
        _stack.AddThemeConstantOverride("separation", 8);
        AddChild(_stack);
    }

    public void Push(string message, IconKind? icon = null, Color? border = null)
    {
        if (message.Length == 0) return;

        if (_entries.Count > 0 && _entries[^1].Message == message)
        {
            _entries[^1].Remaining = 2.5;
            return;
        }

        while (_entries.Count >= 3)
        {
            _entries[0].Card.QueueFree();
            _entries.RemoveAt(0);
        }

        var card = new PanelContainer
        {
            MouseFilter = MouseFilterEnum.Ignore,
            SizeFlagsHorizontal = SizeFlags.ShrinkCenter,
        };
        card.AddThemeStyleboxOverride("panel", UiTheme.Pill(new Color(1f, 0.97f, 0.92f, 0.96f), border ?? UiTheme.Terracotta, 2, 16, 8));

        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 8);
        card.AddChild(row);

        if (icon is IconKind k)
            row.AddChild(new UiIcon(k, 20));
        row.AddChild(UiTheme.MakeLabel(message, 17, UiTheme.Ink, HorizontalAlignment.Center));

        _stack.AddChild(card);
        _entries.Add(new ToastEntry(card, message, 2.5));
    }

    public override void _Process(double delta)
    {
        for (var i = _entries.Count - 1; i >= 0; i--)
        {
            var e = _entries[i];
            e.Remaining -= delta;
            if (e.Remaining <= 0)
            {
                e.Card.QueueFree();
                _entries.RemoveAt(i);
                continue;
            }
            e.Card.Modulate = new Color(1, 1, 1, e.Remaining < 0.35 ? (float)(e.Remaining / 0.35) : 1f);
        }
    }

    private sealed class ToastEntry
    {
        public PanelContainer Card { get; }
        public string Message { get; }
        public double Remaining { get; set; }

        public ToastEntry(PanelContainer card, string message, double remaining)
        {
            Card = card;
            Message = message;
            Remaining = remaining;
        }
    }
}
