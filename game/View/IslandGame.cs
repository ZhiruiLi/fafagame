using Fafagame.Sim;
using Godot;

namespace Fafagame.View;

public partial class IslandGame : Node3D
{
    public SimWorld World => _world;
    private SimWorld _world = null!;
    private CharacterBody3D _body = null!;
    private Node3D _farmer = null!;
    private Node3D _bob = null!;
    private Camera3D _camera = null!;
    private GameHud _hud = null!;
    private Node3D _dynamic = null!;
    private MeshInstance3D _highlight = null!;
    private MeshInstance3D _bobber = null!;
    private int _tool;
    private int _seenRevision = -1;
    private bool _merchantShown;
    private IReadOnlyList<string> _lines = Array.Empty<string>();
    private int _lineIndex;
    private FishPhase _fish = FishPhase.None;
    private double _fishTime;
    private double _fishWait;
    private readonly RandomNumberGenerator _rng = new();
    private string? _shotPath;
    private int _frames;

    public override void _Ready()
    {
        var content = ProjectSettings.GlobalizePath("res://Content");
        var save = Path.Combine(OS.GetUserDataDir(), "save.json");
        var failed = false;
        if (File.Exists(save))
            _world = SimWorld.TryLoad(save, content, out failed);
        else
            _world = SimWorld.CreateNew(content);
        _world.SavePath = save;

        BuildAtmosphere();
        BuildGround();
        BuildBlockers();
        BuildTrees();
        _dynamic = new Node3D { Name = "Dynamic" };
        AddChild(_dynamic);
        _highlight = Clay.Cylinder(this, 0.42f, 0.03f, new Color("#FFF1C9"), Vector3.Zero);
        _highlight.MaterialOverride = Clay.Mat(new Color("#FFF1C9"));
        _bobber = Clay.Ball(this, 0.06f, Palette.Berry, Vector3.Zero);
        _bobber.Visible = false;

        _body = new CharacterBody3D { MotionMode = CharacterBody3D.MotionModeEnum.Floating };
        var shape = new CollisionShape3D
        {
            Shape = new CapsuleShape3D { Radius = 0.28f, Height = 0.9f },
            Position = new Vector3(0, 0.5f, 0),
        };
        _body.AddChild(shape);
        _farmer = Props.Farmer();
        _bob = _farmer.GetNode<Node3D>("Bob");
        _body.AddChild(_farmer);
        _body.Position = new Vector3(_world.Pose.X, 0, _world.Pose.Z);
        AddChild(_body);

        _camera = new Camera3D
        {
            Projection = Camera3D.ProjectionType.Orthogonal,
            Size = 9.2f,
            Current = true,
        };
        _camera.RotationDegrees = new Vector3(-50, 45, 0);
        AddChild(_camera);

        _hud = new GameHud();
        AddChild(_hud);
        _hud.ContinuePressed += AdvanceTalk;
        _hud.ToolPressed += tool => _tool = tool;
        _hud.BuyPressed += () => Act(_world.BuySeed(1), refreshShop: true);
        _hud.SellPressed += (item, count) => Act(_world.Sell(item, count), refreshShop: true);
        _hud.EatPressed += item =>
        {
            var eaten = _world.Eat(item);
            if (!eaten.Ok) _hud.ShowToast(_world.Describe(eaten.Reason));
            _hud.RefreshBag(_world);
        };
        if (failed) _hud.ShowToast(_world.Text.LoadFailed);

        var args = OS.GetCmdlineUserArgs();
        for (var i = 0; i < args.Length - 1; i++)
            if (args[i] == "--shot") _shotPath = args[i + 1];

        RefreshDynamic();
        Props.ShowTool(_farmer, _tool);
    }

    public override void _Process(double delta)
    {
        _frames++;
        var blocking = _hud.Blocking;
        if (!blocking && _fish == FishPhase.None)
            Move((float)delta);
        else
            _body.Velocity = Vector3.Zero;

        _world.SyncPose(new Pose(_body.Position.X, _body.Position.Z, _body.Rotation.Y));
        if (!blocking)
            _world.AdvanceClock(delta);
        TickFish(delta);
        AimHighlight();
        FollowCamera();
        if (_world.Revision != _seenRevision || _merchantShown != _world.MerchantPresent)
            RefreshDynamic();
        _hud.Refresh(_world, _tool);
        Bob((float)delta);
        Props.ShowTool(_farmer, _tool);

        if (_shotPath != null && _frames == 20)
        {
            var image = GetViewport().GetTexture().GetImage();
            image.SavePng(_shotPath);
            GetTree().Quit();
        }
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (@event is InputEventKey key && key.Pressed && !key.Echo)
        {
            if (key.Keycode == Key.E) Use();
            if (key.Keycode == Key.I) _hud.ToggleBag(_world);
            if (key.Keycode == Key.Key1) _tool = 0;
            if (key.Keycode == Key.Key2) _tool = 1;
            if (key.Keycode == Key.Key3) _tool = 2;
            if (key.Keycode == Key.Key4) _tool = 3;
        }
        if (@event is InputEventMouseButton mouse && mouse.Pressed && mouse.ButtonIndex == MouseButton.Left)
            Use();
    }

    private void Move(float delta)
    {
        var basis = _camera.GlobalTransform.Basis;
        var forward = new Vector3(-basis.Z.X, 0, -basis.Z.Z).Normalized();
        var right = new Vector3(basis.X.X, 0, basis.X.Z).Normalized();
        var input = Vector3.Zero;
        if (Input.IsPhysicalKeyPressed(Key.W)) input += forward;
        if (Input.IsPhysicalKeyPressed(Key.S)) input -= forward;
        if (Input.IsPhysicalKeyPressed(Key.D)) input += right;
        if (Input.IsPhysicalKeyPressed(Key.A)) input -= right;
        if (input.LengthSquared() > 0.01f)
        {
            input = input.Normalized();
            _body.Velocity = input * 3.3f;
            _body.Rotation = new Vector3(0, Mathf.Atan2(input.X, input.Z), 0);
        }
        else
        {
            _body.Velocity = Vector3.Zero;
        }
        _body.MoveAndSlide();
        _ = delta;
    }

    private void Use()
    {
        if (_hud.Blocking && _lines.Count > 0)
        {
            AdvanceTalk();
            return;
        }
        if (_fish == FishPhase.Bite)
        {
            FinishFish(true);
            return;
        }
        if (_fish != FishPhase.None) return;
        var player = new Cell(Mathf.FloorToInt(_body.Position.X), Mathf.FloorToInt(_body.Position.Z));
        if (player == SimWorld.TentCell)
        {
            Act(_world.Sleep());
            _body.Position = new Vector3(_world.Pose.X, 0, _world.Pose.Z);
            return;
        }
        if (!TryHighlight(out var cell)) return;
        if (_world.HasCrop(cell) && _world.GrowthAt(cell) >= 4)
        {
            Act(_world.Harvest(cell));
            return;
        }
        CommandResult result = _tool switch
        {
            0 when _world.IsTilled(cell) && !_world.HasCrop(cell) => _world.Plant(cell),
            0 => _world.Till(cell),
            1 => _world.Water(cell),
            2 => _world.BeginFishing(cell),
            _ when _world.TerrainAt(cell) == Terrain.Bush => _world.Forage(cell),
            _ when cell == SimWorld.BoatCell => _world.Talk(cell),
            _ => CommandResult.Fail(RejectReason.BadCell),
        };
        if (_tool == 2 && result.Ok && _world.IsFishing)
            StartFish();
        if (result.Lines.Count > 0)
            OpenTalk(result.Lines);
        else
            Act(result);
    }

    private void Act(CommandResult result, bool refreshShop = false)
    {
        if (!result.Ok) _hud.ShowToast(_world.Describe(result.Reason));
        if (refreshShop && _world.MerchantPresent) _hud.ShowShop(_world);
    }

    private void OpenTalk(IReadOnlyList<string> lines)
    {
        _lines = lines;
        _lineIndex = 0;
        _hud.ShowLines(lines, 0, _world.Text.Continue);
    }

    private void AdvanceTalk()
    {
        _lineIndex++;
        if (_lineIndex < _lines.Count)
        {
            _hud.ShowLines(_lines, _lineIndex, _world.Text.Continue);
            return;
        }
        _hud.HideDialogue();
        _lines = Array.Empty<string>();
        _hud.ShowShop(_world);
    }

    private void StartFish()
    {
        _fish = FishPhase.Wait;
        _fishTime = 0;
        _fishWait = _rng.RandfRange(1.5f, 3f);
        _hud.FishHint(_world.Text.Fishing);
        _bobber.Visible = true;
    }

    private void TickFish(double delta)
    {
        if (_fish == FishPhase.None)
        {
            if (!_world.IsFishing) _bobber.Visible = false;
            return;
        }
        if (!_world.IsFishing)
        {
            _fish = FishPhase.None;
            _hud.FishHint(null);
            _bobber.Visible = false;
            return;
        }
        _fishTime += delta;
        var spot = new Vector3(SimWorld.FishingCell.X + 0.5f, 0.2f, SimWorld.FishingCell.Y + 0.5f);
        _bobber.Position = spot + new Vector3(0, Mathf.Sin((float)_fishTime * 6f) * 0.05f, 0);
        if (_fish == FishPhase.Wait && _fishTime >= _fishWait)
        {
            _fish = FishPhase.Bite;
            _fishTime = 0;
            _hud.FishHint(_world.Text.Bite);
        }
        else if (_fish == FishPhase.Bite && _fishTime >= 0.8)
        {
            FinishFish(false);
        }
    }

    private void FinishFish(bool hooked)
    {
        var result = _world.ResolveFishing(hooked);
        _fish = FishPhase.None;
        _hud.FishHint(null);
        _bobber.Visible = false;
        Act(result);
    }

    private void AimHighlight()
    {
        _highlight.Visible = TryHighlight(out var cell);
        if (!_highlight.Visible) return;
        _highlight.Position = new Vector3(cell.X + 0.5f, 0.06f, cell.Y + 0.5f);
    }

    private bool TryHighlight(out Cell cell)
    {
        cell = default;
        if (_camera == null) return false;
        var mouse = GetViewport().GetMousePosition();
        var origin = _camera.ProjectRayOrigin(mouse);
        var dir = _camera.ProjectRayNormal(mouse);
        if (Mathf.Abs(dir.Y) < 0.0001f) return false;
        var t = -origin.Y / dir.Y;
        if (t <= 0) return false;
        var hit = origin + dir * t;
        cell = new Cell(Mathf.FloorToInt(hit.X), Mathf.FloorToInt(hit.Z));
        var player = new Cell(Mathf.FloorToInt(_body.Position.X), Mathf.FloorToInt(_body.Position.Z));
        return Math.Max(Math.Abs(cell.X - player.X), Math.Abs(cell.Y - player.Y)) <= 1;
    }

    private void FollowCamera()
    {
        var focus = _body.GlobalPosition + new Vector3(0, 0.6f, 0);
        _camera.GlobalPosition = focus + _camera.GlobalTransform.Basis.Z * 16f;
    }

    private void Bob(float delta)
    {
        var moving = _body.Velocity.LengthSquared() > 0.2f;
        var y = moving ? Mathf.Sin(Time.GetTicksMsec() / 140f) * 0.035f : 0f;
        _bob.Position = new Vector3(0, y, 0);
        _ = delta;
    }

    private void RefreshDynamic()
    {
        _seenRevision = _world.Revision;
        _merchantShown = _world.MerchantPresent;
        foreach (var child in _dynamic.GetChildren()) child.QueueFree();
        for (var x = 8; x <= 11; x++)
            for (var y = 8; y <= 11; y++)
            {
                var cell = new Cell(x, y);
                var plot = Props.Plot(_world.IsWatered(cell));
                plot.Position = Center(cell);
                _dynamic.AddChild(plot);
                if (_world.HasCrop(cell))
                {
                    var crop = Props.Crop(_world.GrowthAt(cell));
                    crop.Position = Center(cell);
                    _dynamic.AddChild(crop);
                }
            }
        foreach (var bush in SimWorld.Bushes)
        {
            var node = Props.Bush(_world.FruitReady(bush));
            node.Position = Center(bush);
            _dynamic.AddChild(node);
        }
        var tent = Props.Tent();
        tent.Position = Center(SimWorld.TentCell);
        _dynamic.AddChild(tent);
        if (_world.MerchantPresent)
        {
            var boat = Props.Boat();
            boat.Position = Center(SimWorld.BoatCell) + new Vector3(0, 0.02f, 0);
            _dynamic.AddChild(boat);
            var block = new StaticBody3D { Position = Center(SimWorld.BoatCell) + new Vector3(0, 0.6f, 0) };
            block.AddChild(new CollisionShape3D { Shape = new BoxShape3D { Size = new Vector3(0.92f, 1.2f, 0.92f) } });
            _dynamic.AddChild(block);
        }
    }

    private void BuildAtmosphere()
    {
        var env = new Godot.Environment
        {
            BackgroundMode = Godot.Environment.BGMode.Color,
            BackgroundColor = new Color("#B7D4E4"),
            AmbientLightSource = Godot.Environment.AmbientSource.Color,
            AmbientLightColor = new Color("#FFE7CC"),
            AmbientLightEnergy = 0.62f,
            TonemapMode = Godot.Environment.ToneMapper.Filmic,
            FogEnabled = true,
            FogLightColor = new Color("#D5E6EF"),
            FogDensity = 0.008f,
        };
        AddChild(new WorldEnvironment { Environment = env });
        var sun = new DirectionalLight3D
        {
            RotationDegrees = new Vector3(-46, -32, 0),
            LightColor = new Color("#FFF1D4"),
            LightEnergy = 1.25f,
            ShadowEnabled = true,
        };
        AddChild(sun);
    }

    private void BuildGround()
    {
        AddMesh(new PlaneMesh { Size = new Vector2(28, 16) }, Clay.WaterMat(), new Vector3(10, 0.0f, -2));
        AddMesh(new PlaneMesh { Size = new Vector2(18, 2.2f) }, Clay.Mat(Palette.Sand, 0.7f), new Vector3(10, 0.02f, 3.6f));
        AddMesh(new PlaneMesh { Size = new Vector2(11, 9) }, Clay.Mat(Palette.Grass, 0.7f), new Vector3(9.5f, 0.03f, 9.2f));
        for (var i = 0; i < 7; i++)
        {
            var shell = Clay.Ball(this, 0.05f + (i % 3) * 0.015f, i % 2 == 0 ? Palette.Sail : Palette.Clay,
                new Vector3(3.2f + i * 1.7f, 0.06f, 3.3f + (i % 2) * 0.35f));
            shell.Scale = new Vector3(1.3f, 0.45f, 1f);
        }
    }

    private void BuildTrees()
    {
        for (var x = 0; x < SimWorld.Width; x++)
            for (var y = 0; y < SimWorld.Height; y++)
            {
                var cell = new Cell(x, y);
                if (_world.TerrainAt(cell) != Terrain.Tree) continue;
                var tree = Props.Tree((x * 0.37f + y * 0.17f) % 1f);
                tree.Position = Center(cell);
                tree.Rotation = new Vector3(0, (x * 13 + y * 7) % 6, 0);
                AddChild(tree);
            }
    }

    private void BuildBlockers()
    {
        for (var x = 0; x < SimWorld.Width; x++)
            for (var y = 0; y < SimWorld.Height; y++)
            {
                var cell = new Cell(x, y);
                if (_world.IsWalkable(cell)) continue;
                if (cell == SimWorld.BoatCell) continue;
                var body = new StaticBody3D { Position = Center(cell) + new Vector3(0, 0.6f, 0) };
                body.AddChild(new CollisionShape3D
                {
                    Shape = new BoxShape3D { Size = new Vector3(0.92f, 1.2f, 0.92f) },
                });
                AddChild(body);
            }
    }

    private void AddMesh(Mesh mesh, Material material, Vector3 at)
    {
        AddChild(new MeshInstance3D { Mesh = mesh, MaterialOverride = material, Position = at });
    }

    private static Vector3 Center(Cell cell) => new(cell.X + 0.5f, 0, cell.Y + 0.5f);

    private enum FishPhase { None, Wait, Bite }
}
