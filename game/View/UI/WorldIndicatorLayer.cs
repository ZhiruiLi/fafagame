using Godot;

namespace Fafagame.View.UI;

public readonly record struct WorldBadgeSpec(
    string Id,
    Vector3 WorldPos,
    string Text,
    Color Accent,
    IconKind? Icon = null,
    string? KeyHint = null,
    bool Pulse = false,
    bool DarkBg = true);

public partial class WorldIndicatorLayer : Control
{
    private readonly Dictionary<string, BadgeNode> _badges = new();
    private readonly HashSet<string> _activeIds = new();
    private readonly List<FloatingItem> _floaters = new();

    public override void _Ready()
    {
        AnchorRight = 1;
        AnchorBottom = 1;
        MouseFilter = MouseFilterEnum.Ignore;
    }

    public void SyncBadges(Camera3D? camera, IReadOnlyList<WorldBadgeSpec> specs, bool hiddenByOverlay)
    {
        _activeIds.Clear();
        if (camera == null || hiddenByOverlay)
        {
            foreach (var pair in _badges) pair.Value.Panel.Visible = false;
            return;
        }

        var vpRect = GetViewportRect();
        var now = Time.GetTicksMsec() / 1000.0;

        for (var i = 0; i < specs.Count; i++)
        {
            var spec = specs[i];
            _activeIds.Add(spec.Id);
            if (!_badges.TryGetValue(spec.Id, out var node))
            {
                node = CreateBadgeNode();
                _badges[spec.Id] = node;
                AddChild(node.Panel);
            }

            if (camera.IsPositionBehind(spec.WorldPos))
            {
                node.Panel.Visible = false;
                continue;
            }

            var screen = camera.UnprojectPosition(spec.WorldPos);
            if (!vpRect.Grow(80).HasPoint(screen))
            {
                node.Panel.Visible = false;
                continue;
            }

            UpdateBadgeContent(node, spec);
            var size = node.Panel.GetCombinedMinimumSize();
            var bob = spec.Pulse ? (float)Math.Sin(now * 4.2 + i) * 4f : 0f;
            node.Panel.Size = size;
            node.Panel.Position = new Vector2(
                Mathf.Clamp(screen.X - size.X * 0.5f, 12f, Math.Max(12f, vpRect.Size.X - size.X - 12f)),
                Mathf.Clamp(screen.Y - size.Y - 10f + bob, 12f, Math.Max(12f, vpRect.Size.Y - size.Y - 96f)));
            node.Panel.Visible = true;
        }

        foreach (var (id, node) in _badges)
        {
            if (!_activeIds.Contains(id))
                node.Panel.Visible = false;
        }
    }

    public void SpawnFloatingAtWorld(Camera3D? camera, Vector3 worldPos, string text, Color color, IconKind? icon = null)
    {
        if (camera == null || text.Length == 0 || camera.IsPositionBehind(worldPos)) return;
        SpawnFloatingAtScreen(camera.UnprojectPosition(worldPos), text, color, icon);
    }

    public void SpawnFloatingAtScreen(Vector2 screenPos, string text, Color color, IconKind? icon = null)
    {
        if (text.Length == 0) return;
        var pill = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore };
        pill.AddThemeStyleboxOverride("panel", UiTheme.Pill(new Color(0.18f, 0.12f, 0.10f, 0.88f), color, 2, 11, 5));
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore };
        row.AddThemeConstantOverride("separation", 6);
        pill.AddChild(row);
        if (icon is IconKind k)
            row.AddChild(new UiIcon(k, 18));
        var label = UiTheme.MakeLabel(text, 16, color);
        row.AddChild(label);
        AddChild(pill);

        var minSize = pill.GetCombinedMinimumSize();
        var origin = screenPos - new Vector2(minSize.X * 0.5f, minSize.Y + 8f);
        pill.Position = origin;
        _floaters.Add(new FloatingItem(pill, origin));
    }

    public override void _Process(double delta)
    {
        for (var i = _floaters.Count - 1; i >= 0; i--)
        {
            var item = _floaters[i];
            item.Elapsed += delta;
            var t = (float)(item.Elapsed / 1.15);
            if (t >= 1f)
            {
                item.Node.QueueFree();
                _floaters.RemoveAt(i);
                continue;
            }
            var ease = 1f - (1f - t) * (1f - t);
            item.Node.Position = item.Origin + new Vector2(0, -42f * ease);
            var alpha = t < 0.7f ? 1f : 1f - (t - 0.7f) / 0.3f;
            item.Node.Modulate = new Color(1, 1, 1, alpha);
        }
    }

    private static BadgeNode CreateBadgeNode()
    {
        var panel = new PanelContainer { MouseFilter = MouseFilterEnum.Ignore, Visible = false };
        var row = new HBoxContainer { MouseFilter = MouseFilterEnum.Ignore, Alignment = BoxContainer.AlignmentMode.Center };
        row.AddThemeConstantOverride("separation", 6);
        panel.AddChild(row);

        var icon = new UiIcon(IconKind.Alert, 18) { Visible = false };
        var keyWrap = UiTheme.MakeKeycap("", dark: false, fontSize: 12);
        var keyLabel = keyWrap.GetChild<Label>(0);
        var text = UiTheme.MakeLabel("", 15, UiTheme.CreamText);

        row.AddChild(icon);
        row.AddChild(keyWrap);
        row.AddChild(text);

        return new BadgeNode(panel, icon, keyWrap, keyLabel, text);
    }

    private static void UpdateBadgeContent(BadgeNode node, WorldBadgeSpec spec)
    {
        if (node.LastText != spec.Text || node.LastKey != spec.KeyHint || node.LastIcon != spec.Icon || node.LastDark != spec.DarkBg || node.LastAccent != spec.Accent)
        {
            node.LastText = spec.Text;
            node.LastKey = spec.KeyHint;
            node.LastIcon = spec.Icon;
            node.LastDark = spec.DarkBg;
            node.LastAccent = spec.Accent;

            var bg = spec.DarkBg ? new Color(0.20f, 0.14f, 0.12f, 0.90f) : new Color(1f, 0.97f, 0.92f, 0.95f);
            node.Panel.AddThemeStyleboxOverride("panel", UiTheme.Pill(bg, spec.Accent, 2, 11, 5));

            if (spec.Icon is IconKind k)
            {
                node.Icon.Kind = k;
                node.Icon.Visible = true;
            }
            else
            {
                node.Icon.Visible = false;
            }

            if (!string.IsNullOrEmpty(spec.KeyHint))
            {
                node.KeyLabel.Text = spec.KeyHint;
                node.KeyWrap.Visible = true;
            }
            else
            {
                node.KeyWrap.Visible = false;
            }

            node.Text.Text = spec.Text;
            node.Text.AddThemeColorOverride("font_color", spec.DarkBg ? UiTheme.CreamText : UiTheme.Ink);
        }
    }

    private sealed class BadgeNode
    {
        public PanelContainer Panel { get; }
        public UiIcon Icon { get; }
        public PanelContainer KeyWrap { get; }
        public Label KeyLabel { get; }
        public Label Text { get; }
        public string? LastText { get; set; }
        public string? LastKey { get; set; }
        public IconKind? LastIcon { get; set; }
        public bool LastDark { get; set; }
        public Color LastAccent { get; set; }

        public BadgeNode(PanelContainer panel, UiIcon icon, PanelContainer keyWrap, Label keyLabel, Label text)
        {
            Panel = panel;
            Icon = icon;
            KeyWrap = keyWrap;
            KeyLabel = keyLabel;
            Text = text;
        }
    }

    private sealed class FloatingItem
    {
        public Control Node { get; }
        public Vector2 Origin { get; }
        public double Elapsed { get; set; }

        public FloatingItem(Control node, Vector2 origin)
        {
            Node = node;
            Origin = origin;
        }
    }
}
