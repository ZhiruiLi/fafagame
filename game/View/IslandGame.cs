using Fafagame.Sim;
using Fafagame.View.UI;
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
    private UiRoot _ui = null!;
    private Node3D _dynamic = null!;
    private Node3D _fxRoot = null!;
    private Node3D _selectionFrame = null!;
    private ShaderMaterial _selectionMat = null!;
    private MeshInstance3D _bobber = null!;
    private Node3D _biteAlert = null!;
    private readonly List<ClayParticle> _particles = new();
    private readonly List<WorldBadgeSpec> _badgeBuffer = new(4);
    private int _tool;
    private int _seenRevision = -1;
    private bool _merchantShown;
    private FishPhase _fish = FishPhase.None;
    private double _fishTime;
    private double _fishWait;
    private double _splashCooldown;
    private float _swingLeft;
    private const float SwingDuration = 0.24f;
    private readonly RandomNumberGenerator _rng = new();
    private string? _shotPath;
    private SmokeMode _smokeMode = SmokeMode.None;
    private bool _mouseActive;
    private int _frames;

    public override void _Ready()
    {
        var content = ProjectSettings.GlobalizePath("res://Content");
        var save = Path.Combine(OS.GetUserDataDir(), "save.json");
        var failed = false;
        var args = OS.GetCmdlineUserArgs();
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--shot" && i + 1 < args.Length) _shotPath = args[i + 1];
            if (args[i] == "--smoke-demo") _smokeMode = SmokeMode.FarmActions;
            if (args[i] == "--smoke-dialogue") _smokeMode = SmokeMode.Dialogue;
            if (args[i] == "--smoke-shop") _smokeMode = SmokeMode.Shop;
        }

        if (_smokeMode == SmokeMode.None && File.Exists(save))
            _world = SimWorld.TryLoad(save, content, out failed);
        else
            _world = SimWorld.CreateNew(content);
        if (_smokeMode == SmokeMode.None) _world.SavePath = save;

        BuildAtmosphere();
        BuildGround();
        BuildBlockers();
        BuildTrees();
        _dynamic = new Node3D { Name = "Dynamic" };
        AddChild(_dynamic);
        _fxRoot = new Node3D { Name = "Effects" };
        AddChild(_fxRoot);

        (_selectionFrame, _selectionMat) = Props.SelectionFrame(new Color("#FFE89E"));
        _selectionFrame.Visible = false;
        AddChild(_selectionFrame);

        _bobber = Clay.Ball(this, 0.07f, Palette.Berry, Vector3.Zero);
        _bobber.Visible = false;
        _biteAlert = new Node3D { Visible = false };
        Clay.Capsule(_biteAlert, 0.04f, 0.18f, Palette.Berry, new Vector3(0, 0.42f, 0));
        Clay.Ball(_biteAlert, 0.045f, Palette.Berry, new Vector3(0, 0.24f, 0));
        AddChild(_biteAlert);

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
        _body.Position = SimToWorld(_world.Pose.X, _world.Pose.Z);
        _body.Rotation = new Vector3(0, _world.Pose.Yaw, 0);
        AddChild(_body);

        _camera = new Camera3D
        {
            Projection = Camera3D.ProjectionType.Orthogonal,
            Size = 9.0f,
            Near = 0.5f,
            Far = 80f,
            Current = true,
        };
        _camera.RotationDegrees = new Vector3(-40, 0, 0);
        AddChild(_camera);
        FollowCamera();

        _ui = new UiRoot();
        AddChild(_ui);
        _ui.Hud.ToolSelected += SelectTool;
        _ui.Hud.BagRequested += () => _ui.ToggleBag(_world);
        _ui.DialogueFinished += () =>
        {
            if (_world.MerchantPresent)
                _ui.OpenShop(_world);
        };
        _ui.Modals.BuySeedRequested += OnBuySeed;
        _ui.Modals.SellRequested += OnSellItem;
        _ui.Modals.EatRequested += OnEatItem;
        if (failed) _ui.Toasts.Push(_world.Text.LoadFailed, IconKind.Alert, UiTheme.Berry);

        RefreshDynamic();
        Props.ShowTool(_farmer, _tool);
    }

    public override void _Process(double delta)
    {
        _frames++;
        if (_smokeMode != SmokeMode.None) RunSmokeStep();

        var blocking = _ui.IsBlockingWorld;
        if (!blocking && _fish == FishPhase.None)
            Move((float)delta);
        else
            _body.Velocity = Vector3.Zero;

        SyncPoseToSim();
        if (!blocking)
        {
            var dayBefore = _world.Day;
            var tick = _world.AdvanceClock(delta);
            if (!tick.Ok)
                _ui.Toasts.Push(_world.Describe(tick.Reason), IconKind.Alert, UiTheme.Berry);
            else if (_world.Day > dayBefore)
                OnDayAdvanced(forcedByNight: true);
        }

        TickFish(delta);
        TickSwingAndParticles((float)delta);
        FollowCamera();
        UpdateWorldIndicators();
        if (_world.Revision != _seenRevision || _merchantShown != _world.MerchantPresent)
        {
            RefreshDynamic();
            _ui.Modals.RefreshActive(_world);
        }
        _ui.Hud.Refresh(_world, _tool, ComputeGuideText(), blocking, _ui.IsDialogueOpen);
        Bob((float)delta);
        Props.ShowTool(_farmer, _tool);

        if (_shotPath != null && _frames == 24)
        {
            var image = GetViewport().GetTexture().GetImage();
            image.SavePng(_shotPath);
            GetTree().Quit();
        }
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (@event is InputEventMouseMotion)
            _mouseActive = true;
        if (@event is InputEventKey key && key.Pressed && !key.Echo)
        {
            if (key.Keycode == Key.Escape)
            {
                _ui.HandleEscape();
                return;
            }
            if (key.Keycode == Key.I && !_ui.IsDialogueOpen)
            {
                _ui.ToggleBag(_world);
                return;
            }
            if (key.Keycode is Key.E or Key.Space or Key.Enter && _ui.IsDialogueOpen)
            {
                _ui.AdvanceDialogue();
                return;
            }
            if (key.Keycode == Key.E && !_ui.IsBlockingWorld)
            {
                Use(fromKeyboard: true);
                return;
            }
            if (!_ui.IsBlockingWorld)
            {
                if (key.Keycode == Key.Key1) SelectTool(0);
                if (key.Keycode == Key.Key2) SelectTool(1);
                if (key.Keycode == Key.Key3) SelectTool(2);
                if (key.Keycode == Key.Key4) SelectTool(3);
            }
        }
        if (@event is InputEventMouseButton mouse && mouse.Pressed)
        {
            _mouseActive = true;
            if (mouse.ButtonIndex == MouseButton.Left && !_ui.IsBlockingWorld)
                Use(fromKeyboard: false);
            else if (!_ui.IsBlockingWorld && mouse.ButtonIndex == MouseButton.WheelUp)
                SelectTool((_tool + 3) % 4);
            else if (!_ui.IsBlockingWorld && mouse.ButtonIndex == MouseButton.WheelDown)
                SelectTool((_tool + 1) % 4);
        }
    }

    private void SelectTool(int tool)
    {
        _tool = Math.Clamp(tool, 0, 3);
        Props.ShowTool(_farmer, _tool);
    }

    private void Move(float delta)
    {
        var input = Vector3.Zero;
        if (Input.IsPhysicalKeyPressed(Key.W) || Input.IsPhysicalKeyPressed(Key.Up)) input.Z -= 1f;
        if (Input.IsPhysicalKeyPressed(Key.S) || Input.IsPhysicalKeyPressed(Key.Down)) input.Z += 1f;
        if (Input.IsPhysicalKeyPressed(Key.D) || Input.IsPhysicalKeyPressed(Key.Right)) input.X += 1f;
        if (Input.IsPhysicalKeyPressed(Key.A) || Input.IsPhysicalKeyPressed(Key.Left)) input.X -= 1f;
        if (input.LengthSquared() > 0.01f)
        {
            input = input.Normalized();
            _body.Velocity = input * 3.4f;
            _body.Rotation = new Vector3(0, Mathf.Atan2(input.X, input.Z), 0);
            if (TryMouseCell(out var mc) && !InReach(PlayerCell(), mc))
                _mouseActive = false;
        }
        else
        {
            _body.Velocity = Vector3.Zero;
        }
        _body.MoveAndSlide();
        _ = delta;
    }

    private void Use(bool fromKeyboard)
    {
        if (_ui.IsBlockingWorld) return;
        if (_fish == FishPhase.Bite)
        {
            FinishFish(true);
            return;
        }
        if (_fish != FishPhase.None)
        {
            PopupAtWorld(_bobber.GlobalPosition, _world.Describe(RejectReason.AlreadyFishing), Colors.White, IconKind.Rod);
            return;
        }

        var playerCell = PlayerCell();
        if (fromKeyboard && playerCell == SimWorld.TentCell)
        {
            TrySleepAtTent();
            return;
        }

        var hasMouse = TryMouseCell(out var mouseCell);
        Cell target;
        if (fromKeyboard)
        {
            target = hasMouse && InReach(playerCell, mouseCell) ? mouseCell : FacingCell(playerCell);
        }
        else
        {
            if (!hasMouse) return;
            if (!InReach(playerCell, mouseCell))
            {
                FaceCell(mouseCell);
                PopupAtCell(mouseCell, _world.Text.Feedback.OutOfRange, new Color("#FFD2B8"), IconKind.Alert);
                return;
            }
            target = mouseCell;
        }

        PerformOnCell(playerCell, target);
    }

    private void PerformOnCell(Cell playerCell, Cell cell)
    {
        var fb = _world.Text.Feedback;
        var prevStamina = _world.Stamina;
        var prevDay = _world.Day;

        if (cell != playerCell) FaceCell(cell);

        if (cell == SimWorld.TentCell)
        {
            if (playerCell == SimWorld.TentCell)
                TrySleepAtTent();
            else
                PopupAtCell(cell, fb.EnterTentToSleep, UiTheme.CreamText, IconKind.Tent);
            return;
        }

        if (cell == SimWorld.BoatCell && _world.MerchantPresent)
        {
            TriggerSwing();
            var talk = _world.Talk(cell);
            if (talk.Ok && talk.Lines.Count > 0)
                _ui.StartDialogue(_world.Text.Prompts.MerchantName, talk.Lines, _world.Text.Continue);
            else if (!talk.Ok)
                ShowFailure(cell, talk.Reason);
            return;
        }

        var terrain = _world.TerrainAt(cell);
        if (terrain == Terrain.Bush)
        {
            TriggerSwing();
            if (!_world.FruitReady(cell))
            {
                PopupAtCell(cell, fb.BushEmpty, new Color("#FFE4B5"), IconKind.Fruit);
                return;
            }
            var forage = _world.Forage(cell);
            if (forage.Ok)
            {
                SpawnBurst(Center(cell) + new Vector3(0, 0.35f, 0), Palette.Berry, 6);
                PopupAtCell(cell, fb.Foraged, new Color("#C8F7B5"), IconKind.Fruit);
                CheckRollover(prevDay);
            }
            else
            {
                ShowFailure(cell, forage.Reason);
            }
            return;
        }

        if (_world.HasCrop(cell) && _world.GrowthAt(cell) >= _world.TaroGrowthDays)
        {
            TriggerSwing();
            var harvest = _world.Harvest(cell);
            if (harvest.Ok)
            {
                SpawnBurst(Center(cell) + new Vector3(0, 0.25f, 0), Palette.Clay, 8);
                PopupAtCell(cell, fb.Harvested, new Color("#FFE89E"), IconKind.Taro);
                _ui.Toasts.Push(fb.Harvested, IconKind.Taro, UiTheme.Terracotta);
                CheckRollover(prevDay);
            }
            else
            {
                ShowFailure(cell, harvest.Reason);
            }
            return;
        }

        if (terrain == Terrain.Soil)
        {
            HandleSoilAction(cell, prevStamina, prevDay);
            return;
        }

        if (terrain is Terrain.Fishing or Terrain.Water)
        {
            if (_tool != 2)
            {
                PopupAtCell(cell, fb.UseRodToFish, new Color("#CBE8EE"), IconKind.Rod);
                return;
            }
            var fishTarget = cell;
            if (terrain == Terrain.Water)
            {
                if (InReach(playerCell, SimWorld.FishingCell))
                    fishTarget = SimWorld.FishingCell;
                else
                {
                    PopupAtCell(cell, fb.FishAtPier, new Color("#CBE8EE"), IconKind.Rod);
                    return;
                }
            }
            FaceCell(fishTarget);
            TriggerSwing();
            var cast = _world.BeginFishing(fishTarget);
            if (cast.Ok && _world.IsFishing)
            {
                StartFish();
                SpawnBurst(FishBobberHome(), Palette.Sea, 6);
                PopupAtWorld(FishBobberHome(), string.Format(fb.CastRod, prevStamina - _world.Stamina), new Color("#CBE8EE"), IconKind.Rod);
            }
            else if (_world.Day > prevDay)
            {
                OnDayAdvanced(forcedByNight: true);
            }
            else if (!cast.Ok)
            {
                ShowFailure(fishTarget, cast.Reason);
            }
            return;
        }

        TriggerSwing();
        PopupAtCell(cell, _world.Describe(RejectReason.BadCell), new Color("#FFD2B8"));
    }

    private void HandleSoilAction(Cell cell, int prevStamina, int prevDay)
    {
        var fb = _world.Text.Feedback;
        if (_tool == 0)
        {
            if (!_world.IsTilled(cell))
            {
                TriggerSwing();
                var till = _world.Till(cell);
                if (till.Ok)
                {
                    SpawnBurst(Center(cell) + new Vector3(0, 0.12f, 0), Palette.Dirt, 7);
                    PopupAtCell(cell, string.Format(fb.Tilled, prevStamina - _world.Stamina), new Color("#FFE89E"), IconKind.Hoe);
                    CheckRollover(prevDay);
                }
                else
                {
                    ShowFailure(cell, till.Reason);
                }
                return;
            }
            if (!_world.HasCrop(cell))
            {
                PlantSeedOnCell(cell, prevDay);
                return;
            }
            ShowCropProgressHint(cell);
            return;
        }

        if (_tool == 1)
        {
            if (!_world.IsTilled(cell))
            {
                PopupAtCell(cell, fb.TillFirst, new Color("#FFE4B5"), IconKind.Hoe);
                return;
            }
            if (_world.IsWatered(cell))
            {
                PopupAtCell(cell, fb.AlreadyWatered, new Color("#CBE8EE"), IconKind.Can);
                return;
            }
            TriggerSwing();
            var water = _world.Water(cell);
            if (water.Ok)
            {
                SpawnBurst(Center(cell) + new Vector3(0, 0.16f, 0), Palette.Sea, 8);
                PopupAtCell(cell, string.Format(fb.Watered, prevStamina - _world.Stamina), new Color("#B5EAFF"), IconKind.Can);
                CheckRollover(prevDay);
            }
            else
            {
                ShowFailure(cell, water.Reason);
            }
            return;
        }

        if (_tool == 3)
        {
            if (!_world.IsTilled(cell))
            {
                PopupAtCell(cell, fb.TillFirst, new Color("#FFE4B5"), IconKind.Hoe);
                return;
            }
            if (!_world.HasCrop(cell))
            {
                PlantSeedOnCell(cell, prevDay);
                return;
            }
            ShowCropProgressHint(cell);
            return;
        }

        PopupAtCell(cell, fb.FishAtPier, new Color("#CBE8EE"), IconKind.Rod);
    }

    private void PlantSeedOnCell(Cell cell, int prevDay)
    {
        TriggerSwing();
        var plant = _world.Plant(cell);
        if (plant.Ok)
        {
            SpawnBurst(Center(cell) + new Vector3(0, 0.16f, 0), Palette.LeafLight, 6);
            PopupAtCell(cell, string.Format(_world.Text.Feedback.Planted, _world.Count(ItemId.TaroSeed)), new Color("#C8F7B5"), IconKind.Seed);
            CheckRollover(prevDay);
        }
        else
        {
            ShowFailure(cell, plant.Reason);
        }
    }

    private void ShowCropProgressHint(Cell cell)
    {
        var fb = _world.Text.Feedback;
        var growth = _world.GrowthAt(cell);
        var msg = _world.IsWatered(cell)
            ? string.Format(fb.CropWatered, growth, _world.TaroGrowthDays)
            : string.Format(fb.CropNeedsWater, growth, _world.TaroGrowthDays);
        PopupAtCell(cell, msg, new Color("#FFE89E"), IconKind.Taro);
    }

    private void TrySleepAtTent()
    {
        SyncPoseToSim();
        var sleep = _world.Sleep();
        if (sleep.Ok)
            OnDayAdvanced(forcedByNight: false);
        else
            ShowFailure(SimWorld.TentCell, sleep.Reason);
    }

    private void CheckRollover(int prevDay)
    {
        if (_world.Day > prevDay)
            OnDayAdvanced(forcedByNight: true);
    }

    private void OnDayAdvanced(bool forcedByNight)
    {
        _body.Position = Center(SimWorld.TentCell);
        _body.Rotation = Vector3.Zero;
        SyncPoseToSim();
        SpawnBurst(_body.Position + new Vector3(0, 0.7f, 0), new Color("#FFF1C9"), 8);
        var message = forcedByNight
            ? string.Format(_world.Text.Reasons.GetValueOrDefault("dayEnded", _world.Text.Feedback.Slept), _world.Day)
            : string.Format(_world.Text.Feedback.Slept, _world.Day);
        _ui.Toasts.Push(message, IconKind.Sun, UiTheme.Leaf);
    }

    private void OnBuySeed()
    {
        var prevGold = _world.Gold;
        var res = _world.BuySeed(1);
        if (res.Ok)
            _ui.Toasts.Push(string.Format(_world.Text.Feedback.BoughtSeed, prevGold - _world.Gold), IconKind.Seed, UiTheme.Leaf);
        else
            _ui.Toasts.Push(_world.Describe(res.Reason), IconKind.Alert, UiTheme.Berry);
        _ui.Modals.RefreshActive(_world);
    }

    private void OnSellItem(ItemId item, int count)
    {
        var prevGold = _world.Gold;
        var res = _world.Sell(item, count);
        if (res.Ok)
            _ui.Toasts.Push(string.Format(_world.Text.Feedback.Sold, _world.Gold - prevGold), IconKind.Coin, UiTheme.Gold);
        else
            _ui.Toasts.Push(_world.Describe(res.Reason), IconKind.Alert, UiTheme.Berry);
        _ui.Modals.RefreshActive(_world);
    }

    private void OnEatItem(ItemId item)
    {
        var prevStamina = _world.Stamina;
        var res = _world.Eat(item);
        if (res.Ok)
        {
            var gained = _world.Stamina - prevStamina;
            var msg = string.Format(_world.Text.Feedback.Ate, gained);
            _ui.Toasts.Push(msg, IconKind.Stamina, UiTheme.Leaf);
            PopupAtWorld(_body.GlobalPosition + new Vector3(0, 1.25f, 0), msg, new Color("#C8F7B5"), IconKind.Stamina);
            SpawnBurst(_body.GlobalPosition + new Vector3(0, 0.8f, 0), Palette.LeafLight, 6);
        }
        else
        {
            _ui.Toasts.Push(_world.Describe(res.Reason), IconKind.Alert, UiTheme.Berry);
        }
        _ui.Modals.RefreshActive(_world);
    }

    private void ShowFailure(Cell cell, RejectReason reason)
    {
        var text = _world.Describe(reason);
        PopupAtCell(cell, text, new Color("#FFB89E"), IconKind.Alert);
        _ui.Toasts.Push(text, IconKind.Alert, UiTheme.Berry);
    }

    private void StartFish()
    {
        _fish = FishPhase.Wait;
        _fishTime = 0;
        _splashCooldown = 0;
        _fishWait = _rng.RandfRange(1.5f, 3f);
        _ui.Hud.SetFishBanner(_world.Text.Fishing, urgent: false, _world.Text.Prompts.KeyUse);
        _bobber.Position = FishBobberHome();
        _bobber.Visible = true;
        _biteAlert.Visible = false;
    }

    private void TickFish(double delta)
    {
        if (_fish == FishPhase.None)
        {
            if (!_world.IsFishing)
            {
                _bobber.Visible = false;
                _biteAlert.Visible = false;
            }
            return;
        }
        if (!_world.IsFishing)
        {
            _fish = FishPhase.None;
            _ui.Hud.SetFishBanner(null, false, "");
            _bobber.Visible = false;
            _biteAlert.Visible = false;
            return;
        }
        _fishTime += delta;
        var spot = FishBobberHome();
        if (_fish == FishPhase.Wait)
        {
            _bobber.Position = spot + new Vector3(0, Mathf.Sin((float)_fishTime * 5.5f) * 0.04f, 0);
            if (_fishTime >= _fishWait)
            {
                _fish = FishPhase.Bite;
                _fishTime = 0;
                _ui.Hud.SetFishBanner(_world.Text.Bite, urgent: true, _world.Text.Prompts.KeyUse);
                _biteAlert.Visible = true;
                SpawnBurst(spot, Colors.White, 7);
            }
        }
        else if (_fish == FishPhase.Bite)
        {
            _bobber.Position = spot + new Vector3(0, -0.06f + Mathf.Sin((float)_fishTime * 28f) * 0.07f, 0);
            _biteAlert.Position = spot + new Vector3(0, Mathf.Abs(Mathf.Sin((float)_fishTime * 16f)) * 0.08f, 0);
            _splashCooldown -= delta;
            if (_splashCooldown <= 0)
            {
                _splashCooldown = 0.18;
                SpawnBurst(spot, new Color("#D8F1F5"), 3);
            }
            if (_fishTime >= 0.85)
                FinishFish(false);
        }
    }

    private void FinishFish(bool hooked)
    {
        var spot = FishBobberHome();
        var result = _world.ResolveFishing(hooked);
        _fish = FishPhase.None;
        _ui.Hud.SetFishBanner(null, false, "");
        _bobber.Visible = false;
        _biteAlert.Visible = false;
        TriggerSwing();
        if (result.Ok && hooked)
        {
            SpawnBurst(spot + new Vector3(0, 0.15f, 0), Palette.Sea, 9);
            PopupAtWorld(spot + new Vector3(0, 0.3f, 0), _world.Text.Feedback.FishCaught, new Color("#C8F7B5"), IconKind.Fish);
            _ui.Toasts.Push(_world.Text.Feedback.FishCaught, IconKind.Fish, UiTheme.Sea);
        }
        else if (result.Ok)
        {
            PopupAtWorld(spot + new Vector3(0, 0.2f, 0), _world.Text.Feedback.FishMissed, new Color("#FFD2B8"), IconKind.Alert);
        }
        else
        {
            _ui.Toasts.Push(_world.Describe(result.Reason), IconKind.Alert, UiTheme.Berry);
        }
    }

    private void UpdateWorldIndicators()
    {
        _badgeBuffer.Clear();
        var p = _world.Text.Prompts;
        var blocking = _ui.IsBlockingWorld;

        if (_world.MerchantPresent)
        {
            var boatWorld = Center(SimWorld.BoatCell) + new Vector3(0.1f, 1.15f, 0);
            if (!_world.IntroSeen)
            {
                _badgeBuffer.Add(new WorldBadgeSpec(
                    "merchant",
                    boatWorld,
                    p.BadgeMerchantNew,
                    UiTheme.Berry,
                    IconKind.Alert,
                    KeyHint: null,
                    Pulse: true,
                    DarkBg: false));
            }
            else if (Chebyshev(PlayerCell(), SimWorld.BoatCell) <= 4)
            {
                _badgeBuffer.Add(new WorldBadgeSpec(
                    "merchant",
                    boatWorld,
                    p.BadgeMerchantOpen,
                    UiTheme.Sea,
                    IconKind.Merchant,
                    KeyHint: null,
                    Pulse: false,
                    DarkBg: true));
            }
        }

        if (_world.Stamina <= 30 || _world.Hour >= 20)
        {
            _badgeBuffer.Add(new WorldBadgeSpec(
                "tent",
                Center(SimWorld.TentCell) + new Vector3(0, 0.95f, 0),
                p.BadgeTentRest,
                UiTheme.Amber,
                IconKind.Tent,
                KeyHint: null,
                Pulse: true,
                DarkBg: true));
        }

        if (blocking || _fish != FishPhase.None)
        {
            _selectionFrame.Visible = false;
            _ui.Indicators.SyncBadges(_camera, _badgeBuffer, blocking);
            return;
        }

        var player = PlayerCell();
        Cell hovered = default;
        var hasMouse = _mouseActive && TryMouseCell(out hovered);
        var cell = hasMouse ? hovered : FacingCell(player);
        var inReach = InReach(player, cell);
        var dist = Chebyshev(player, cell);

        if (player == SimWorld.TentCell && (!hasMouse || cell == SimWorld.TentCell))
        {
            _selectionFrame.Visible = true;
            _selectionFrame.Position = Center(SimWorld.TentCell) + new Vector3(0, 0.055f, 0);
            _selectionMat.SetShaderParameter("albedo", new Color("#FFE57F"));
            _badgeBuffer.RemoveAll(b => b.Id == "tent");
            _badgeBuffer.Add(new WorldBadgeSpec(
                "target",
                Center(SimWorld.TentCell) + new Vector3(0, 0.95f, 0),
                p.Sleep,
                UiTheme.Terracotta,
                IconKind.Tent,
                KeyHint: p.KeyUse,
                Pulse: false,
                DarkBg: true));
            _ui.Indicators.SyncBadges(_camera, _badgeBuffer, false);
            return;
        }

        if (!InMap(cell) || dist > 6)
        {
            _selectionFrame.Visible = false;
            _ui.Indicators.SyncBadges(_camera, _badgeBuffer, false);
            return;
        }

        _selectionFrame.Visible = true;
        var pulse = 1f + Mathf.Sin(Time.GetTicksMsec() / 160f) * 0.03f;
        _selectionFrame.Scale = new Vector3(pulse, 1f, pulse);
        _selectionFrame.Position = Center(cell) + new Vector3(0, 0.055f, 0);

        if (!inReach)
        {
            _selectionMat.SetShaderParameter("albedo", new Color("#E08363"));
            if (IsInterestingCell(cell))
            {
                _badgeBuffer.Add(new WorldBadgeSpec(
                    "target",
                    Center(cell) + new Vector3(0, 0.45f, 0),
                    p.WalkCloser,
                    UiTheme.Berry,
                     null,
                    KeyHint: null,
                    Pulse: false,
                    DarkBg: true));
            }
            _ui.Indicators.SyncBadges(_camera, _badgeBuffer, false);
            return;
        }

        var desc = DescribeCellAction(player, cell, out var actionable, out var icon);
        _selectionMat.SetShaderParameter("albedo", actionable ? new Color("#FFE57F") : new Color("#FFF6E8"));
        if (desc.Length > 0)
        {
            if (cell == SimWorld.BoatCell) _badgeBuffer.RemoveAll(b => b.Id == "merchant");
            if (cell == SimWorld.TentCell) _badgeBuffer.RemoveAll(b => b.Id == "tent");
            _badgeBuffer.Add(new WorldBadgeSpec(
                "target",
                Center(cell) + new Vector3(0, cell == SimWorld.BoatCell ? 1.15f : 0.48f, 0),
                desc,
                actionable ? UiTheme.Terracotta : UiTheme.WoodBorder,
                icon,
                KeyHint: actionable ? p.KeyUse : null,
                Pulse: false,
                DarkBg: true));
        }

        _ui.Indicators.SyncBadges(_camera, _badgeBuffer, false);
    }

    private bool IsInterestingCell(Cell cell)
    {
        if (cell == SimWorld.BoatCell && _world.MerchantPresent) return true;
        if (cell == SimWorld.TentCell || cell == SimWorld.FishingCell) return true;
        var t = _world.TerrainAt(cell);
        return t is Terrain.Soil or Terrain.Bush;
    }

    private string DescribeCellAction(Cell player, Cell cell, out bool actionable, out IconKind? icon)
    {
        var p = _world.Text.Prompts;
        var costs = _world.Costs;
        actionable = true;
        icon = null;

        if (cell == SimWorld.TentCell)
        {
            icon = IconKind.Tent;
            if (player == SimWorld.TentCell) return p.Sleep;
            actionable = false;
            return _world.Text.Feedback.EnterTentToSleep;
        }
        if (cell == SimWorld.BoatCell && _world.MerchantPresent)
        {
            icon = IconKind.Merchant;
            return p.TalkMerchant;
        }

        var terrain = _world.TerrainAt(cell);
        if (terrain == Terrain.Bush)
        {
            icon = IconKind.Fruit;
            if (_world.FruitReady(cell)) return string.Format(p.Forage, costs.Forage);
            actionable = false;
            return p.BushRegrow;
        }
        if (_world.HasCrop(cell) && _world.GrowthAt(cell) >= _world.TaroGrowthDays)
        {
            icon = IconKind.Taro;
            return string.Format(p.Harvest, costs.Harvest);
        }

        if (terrain == Terrain.Soil)
        {
            if (_tool == 0)
            {
                if (!_world.IsTilled(cell))
                {
                    icon = IconKind.Hoe;
                    return string.Format(p.Till, costs.Till);
                }
                if (!_world.HasCrop(cell))
                {
                    icon = IconKind.Seed;
                    return string.Format(p.Plant, _world.Count(ItemId.TaroSeed), costs.Plant);
                }
            }
            else if (_tool == 1)
            {
                if (_world.IsTilled(cell) && !_world.IsWatered(cell))
                {
                    icon = IconKind.Can;
                    return string.Format(p.Water, costs.Water);
                }
                if (!_world.IsTilled(cell))
                {
                    actionable = false;
                    icon = IconKind.Hoe;
                    return _world.Text.Feedback.TillFirst;
                }
            }
            else if (_tool == 3 && _world.IsTilled(cell) && !_world.HasCrop(cell))
            {
                icon = IconKind.Seed;
                return string.Format(p.Plant, _world.Count(ItemId.TaroSeed), costs.Plant);
            }

            if (_world.HasCrop(cell))
            {
                actionable = false;
                icon = IconKind.Taro;
                var state = _world.IsWatered(cell)
                    ? _world.Text.Feedback.AlreadyWatered
                    : string.Format(p.Water, costs.Water);
                return string.Format(p.CropGrowing, _world.GrowthAt(cell), _world.TaroGrowthDays, state);
            }
        }

        if (terrain is Terrain.Fishing or Terrain.Water)
        {
            icon = IconKind.Rod;
            if (_tool == 2 && (terrain == Terrain.Fishing || InReach(player, SimWorld.FishingCell)))
                return string.Format(p.Fish, costs.Fish);
            actionable = false;
            return _tool == 2 ? _world.Text.Feedback.FishAtPier : _world.Text.Feedback.UseRodToFish;
        }

        actionable = false;
        return "";
    }

    private string ComputeGuideText()
    {
        var p = _world.Text.Prompts;
        if (!_world.IntroSeen && _world.MerchantPresent)
            return p.GuideTalkMerchant;

        var anyCrop = false;
        var anyUnwatered = false;
        var anyMature = false;
        for (var x = 8; x <= 11; x++)
        {
            for (var y = 8; y <= 11; y++)
            {
                var c = new Cell(x, y);
                if (!_world.HasCrop(c)) continue;
                anyCrop = true;
                if (_world.GrowthAt(c) >= _world.TaroGrowthDays) anyMature = true;
                else if (!_world.IsWatered(c)) anyUnwatered = true;
            }
        }

        if (anyMature) return p.GuideHarvestReady;
        if (_world.Stamina <= 24) return p.GuideLowStamina;
        if (anyUnwatered) return p.GuideWaterCrops;
        if (!anyCrop && _world.Count(ItemId.TaroSeed) > 0) return p.GuideTillAndPlant;
        return string.Format(p.GuideExplore, _world.NextMerchantDay);
    }

    private bool TryMouseCell(out Cell cell)
    {
        cell = default;
        if (_camera == null) return false;
        var vp = GetViewport();
        var mouse = vp.GetMousePosition();
        var rect = vp.GetVisibleRect();
        if (!rect.HasPoint(mouse)) return false;
        var origin = _camera.ProjectRayOrigin(mouse);
        var dir = _camera.ProjectRayNormal(mouse);
        if (Mathf.Abs(dir.Y) < 0.0001f) return false;
        var t = -origin.Y / dir.Y;
        if (t <= 0) return false;
        var hit = origin + dir * t;
        cell = WorldToCell(hit.X, hit.Z);
        return InMap(cell);
    }

    private void FollowCamera()
    {
        var focus = _body.GlobalPosition + new Vector3(0, 0.55f, 0);
        _camera.GlobalPosition = focus + _camera.GlobalTransform.Basis.Z * 18f;
    }

    private void Bob(float delta)
    {
        var moving = _body.Velocity.LengthSquared() > 0.2f;
        var walkY = moving ? Mathf.Abs(Mathf.Sin(Time.GetTicksMsec() / 115f)) * 0.055f : 0f;
        var swingHop = _swingLeft > 0f ? Mathf.Sin((_swingLeft / SwingDuration) * Mathf.Pi) * 0.06f : 0f;
        _bob.Position = new Vector3(0, walkY + swingHop, 0);
        _ = delta;
    }

    private void TriggerSwing() => _swingLeft = SwingDuration;

    private void TickSwingAndParticles(float delta)
    {
        if (_swingLeft > 0f)
        {
            _swingLeft = Mathf.Max(0f, _swingLeft - delta);
            Props.AnimateSwing(_farmer, 1f - _swingLeft / SwingDuration);
        }
        else
        {
            Props.AnimateSwing(_farmer, 0f);
        }

        for (var i = _particles.Count - 1; i >= 0; i--)
        {
            var p = _particles[i];
            p.Age += delta;
            if (p.Age >= p.Life)
            {
                p.Mesh.QueueFree();
                _particles.RemoveAt(i);
                continue;
            }
            p.Velocity += new Vector3(0, -9.5f * delta, 0);
            p.Mesh.Position += p.Velocity * delta;
            if (p.Mesh.Position.Y < 0.04f)
            {
                p.Mesh.Position = new Vector3(p.Mesh.Position.X, 0.04f, p.Mesh.Position.Z);
                p.Velocity = new Vector3(p.Velocity.X * 0.5f, 0f, p.Velocity.Z * 0.5f);
            }
            var shrink = 1f - p.Age / p.Life;
            p.Mesh.Scale = Vector3.One * shrink;
        }
    }

    private void SpawnBurst(Vector3 origin, Color color, int count)
    {
        for (var i = 0; i < count; i++)
        {
            var angle = _rng.RandfRange(0f, Mathf.Tau);
            var speed = _rng.RandfRange(0.7f, 1.8f);
            var up = _rng.RandfRange(1.8f, 3.2f);
            var ball = Clay.Ball(_fxRoot, _rng.RandfRange(0.035f, 0.06f), color, origin);
            _particles.Add(new ClayParticle(
                ball,
                new Vector3(Mathf.Cos(angle) * speed, up, Mathf.Sin(angle) * speed),
                _rng.RandfRange(0.32f, 0.48f)));
        }
    }

    private void PopupAtCell(Cell cell, string message, Color color, IconKind? icon = null) =>
        PopupAtWorld(Center(cell) + new Vector3(0, 0.65f, 0), message, color, icon);

    private void PopupAtWorld(Vector3 worldPos, string message, Color color, IconKind? icon = null) =>
        _ui.Indicators.SpawnFloatingAtWorld(_camera, worldPos, message, color, icon);

    private void FaceCell(Cell cell)
    {
        var target = Center(cell);
        var diff = target - _body.Position;
        if (diff.LengthSquared() < 0.001f) return;
        _body.Rotation = new Vector3(0, Mathf.Atan2(diff.X, diff.Z), 0);
    }

    private Cell PlayerCell() => WorldToCell(_body.Position.X, _body.Position.Z);

    private Cell FacingCell(Cell from)
    {
        var yaw = _body.Rotation.Y;
        var dx = Mathf.RoundToInt(Mathf.Sin(yaw));
        var dz = Mathf.RoundToInt(Mathf.Cos(yaw));
        if (dx == 0 && dz == 0) dz = 1;
        return new Cell(from.X + dx, from.Y - dz);
    }

    private void SyncPoseToSim() =>
        _world.SyncPose(new Pose(_body.Position.X, SimWorld.Height - _body.Position.Z, _body.Rotation.Y));

    private void RefreshDynamic()
    {
        _seenRevision = _world.Revision;
        _merchantShown = _world.MerchantPresent;
        foreach (var child in _dynamic.GetChildren()) child.QueueFree();
        for (var x = 8; x <= 11; x++)
            for (var y = 8; y <= 11; y++)
            {
                var cell = new Cell(x, y);
                var plot = Props.Plot(_world.IsTilled(cell), _world.IsWatered(cell));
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
            AmbientLightEnergy = 0.66f,
            TonemapMode = Godot.Environment.ToneMapper.Filmic,
            FogEnabled = true,
            FogLightColor = new Color("#D5E6EF"),
            FogDensity = 0.006f,
        };
        AddChild(new WorldEnvironment { Environment = env });
        var sun = new DirectionalLight3D
        {
            RotationDegrees = new Vector3(-48, -26, 0),
            LightColor = new Color("#FFF3DA"),
            LightEnergy = 1.25f,
            ShadowEnabled = true,
        };
        AddChild(sun);
    }

    private void BuildGround()
    {
        AddMesh(new PlaneMesh { Size = new Vector2(44, 22) }, Clay.WaterMat(), new Vector3(10f, 0.0f, 24f));
        AddMesh(new PlaneMesh { Size = new Vector2(40, 22) }, Clay.Mat(new Color("#98B475"), 0.7f), new Vector3(10f, 0.01f, 2f));
        AddMesh(new PlaneMesh { Size = new Vector2(19.2f, 2.5f) }, Clay.Mat(Palette.Sand, 0.7f), new Vector3(10f, 0.02f, 11.95f));
        AddMesh(new PlaneMesh { Size = new Vector2(11.4f, 8.3f) }, Clay.Mat(Palette.Grass, 0.7f), new Vector3(9.5f, 0.028f, 6.95f));
        AddMesh(new PlaneMesh { Size = new Vector2(4.25f, 4.25f) }, Clay.Mat(new Color("#C3A478"), 0.7f), new Vector3(10f, 0.032f, 6.0f));

        var pier = Props.FishingSpot();
        pier.Position = Center(SimWorld.FishingCell);
        AddChild(pier);

        for (var i = 0; i < 7; i++)
        {
            var shell = Clay.Ball(this, 0.05f + (i % 3) * 0.015f, i % 2 == 0 ? Palette.Sail : Palette.Clay,
                new Vector3(3.2f + i * 1.8f, 0.055f, 11.6f + (i % 2) * 0.55f));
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

    private void RunSmokeStep()
    {
        if (_smokeMode == SmokeMode.Dialogue && _frames == 3)
        {
            _body.Position = Center(new Cell(12, 4));
            SyncPoseToSim();
            PerformOnCell(new Cell(12, 4), SimWorld.BoatCell);
        }
        else if (_smokeMode == SmokeMode.Shop)
        {
            if (_frames == 3)
            {
                _body.Position = Center(new Cell(12, 4));
                SyncPoseToSim();
                _world.Debug.GiveItem(ItemId.Fruit, 2);
                _world.Debug.GiveItem(ItemId.Taro, 1);
                _world.Debug.AddGold(30);
                PerformOnCell(new Cell(12, 4), SimWorld.BoatCell);
            }
            else if (_frames is >= 4 and <= 7)
            {
                _ui.AdvanceDialogue();
            }
        }
        else if (_smokeMode == SmokeMode.FarmActions)
        {
            if (_frames == 2)
            {
                _body.Position = Center(new Cell(12, 4));
                SyncPoseToSim();
                PerformOnCell(new Cell(12, 4), SimWorld.BoatCell);
            }
            else if (_frames is >= 3 and <= 6)
            {
                _ui.AdvanceDialogue();
            }
            else if (_frames == 8)
            {
                _ui.HandleEscape();
                _body.Position = Center(new Cell(9, 7));
                _body.Rotation = new Vector3(0, Mathf.Pi, 0);
                SyncPoseToSim();
                FollowCamera();
                SelectTool(0);
                PerformOnCell(new Cell(9, 7), new Cell(9, 8));
                PerformOnCell(new Cell(9, 7), new Cell(9, 8));
                PerformOnCell(new Cell(9, 7), new Cell(10, 8));
            }
            else if (_frames == 14)
            {
                SelectTool(1);
                PerformOnCell(new Cell(9, 7), new Cell(9, 8));
                SelectTool(0);
                FaceCell(new Cell(10, 8));
            }
        }
    }

    private void AddMesh(Mesh mesh, Material material, Vector3 at)
    {
        AddChild(new MeshInstance3D { Mesh = mesh, MaterialOverride = material, Position = at });
    }

    private static Vector3 SimToWorld(float sx, float sz) => new(sx, 0f, SimWorld.Height - sz);
    private static Vector3 Center(Cell cell) => new(cell.X + 0.5f, 0f, SimWorld.Height - cell.Y - 0.5f);
    private static Cell WorldToCell(float wx, float wz) =>
        new(Mathf.FloorToInt(wx), Mathf.FloorToInt(SimWorld.Height - wz));
    private static Vector3 FishBobberHome() => Center(SimWorld.FishingCell) + new Vector3(0, 0.14f, 0.28f);
    private static int Chebyshev(Cell a, Cell b) => Math.Max(Math.Abs(a.X - b.X), Math.Abs(a.Y - b.Y));
    private static bool InReach(Cell a, Cell b) => Chebyshev(a, b) <= 1;
    private static bool InMap(Cell c) => c.X is >= 0 and < SimWorld.Width && c.Y is >= 0 and < SimWorld.Height;

    private enum FishPhase { None, Wait, Bite }
    private enum SmokeMode { None, Dialogue, Shop, FarmActions }

    private sealed class ClayParticle
    {
        public MeshInstance3D Mesh { get; }
        public Vector3 Velocity { get; set; }
        public float Life { get; }
        public float Age { get; set; }

        public ClayParticle(MeshInstance3D mesh, Vector3 velocity, float life)
        {
            Mesh = mesh;
            Velocity = velocity;
            Life = life;
        }
    }
}
