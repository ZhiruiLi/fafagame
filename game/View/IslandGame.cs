using Fafagame.Sim;
using Fafagame.View.UI;
using Godot;

namespace Fafagame.View;

public partial class IslandGame : Node3D
{
    public SimWorld? World => _playing ? _world : null;
    private SimWorld _world = null!;
    private bool _playing;
    private CharacterBody3D _body = null!;
    private readonly Props _props = new();
    private FarmerView _farmer = null!;
    private AnimationPlayer? _merchantAnimation;
    private Camera3D _camera = null!;
    private UiRoot _ui = null!;
    private Node3D _dynamic = null!;
    private Node3D _outdoors = null!;
    private TentInterior _interior = null!;
    private CanvasLayer _shadeLayer = null!;
    private ColorRect _shade = null!;
    private Label _shadeLabel = null!;
    private ShadePhase _shadePhase;
    private float _shadeTime;
    private Action? _shadeAction;
    private string? _shadeHold;
    private Node3D _fxRoot = null!;
    private Node3D _selectionFrame = null!;
    private ShaderMaterial _selectionMat = null!;
    private Node3D _bobber = null!;
    private Node3D _biteAlert = null!;
    private readonly List<ClayParticle> _particles = new();
    private readonly List<WorldBadgeSpec> _badgeBuffer = new(4);
    private int _seenRevision = -1;
    private bool _merchantShown;
    private FishPhase _fish = FishPhase.None;
    private double _fishTime;
    private double _fishWait;
    private double _splashCooldown;
    private readonly RandomNumberGenerator _rng = new();
    private string? _shotPath;
    private SmokeMode _smokeMode = SmokeMode.None;
    private bool _mouseActive;
    private int _frames;
    private string? _autoDialogueId;
    private string? _merchantTalkId;
    private bool _openShopAfterDialogue;
    private bool _welcomeMode;
    private string _contentDir = "";
    private string _savePath = "";
    private WelcomeScreen? _welcome;

    public override void _Ready()
    {
        _contentDir = ProjectSettings.GlobalizePath("res://Content");
        _savePath = Path.Combine(OS.GetUserDataDir(), "save.json");
        var args = OS.GetCmdlineUserArgs();
        for (var i = 0; i < args.Length; i++)
        {
            if (args[i] == "--shot" && i + 1 < args.Length) _shotPath = args[i + 1];
            if (args[i] == "--welcome") _welcomeMode = true;
            if (args[i] == "--smoke-demo") _smokeMode = SmokeMode.FarmActions;
            if (args[i] == "--smoke-dialogue") _smokeMode = SmokeMode.Dialogue;
            if (args[i] == "--smoke-shop") _smokeMode = SmokeMode.Shop;
            if (args[i] == "--smoke-bag") _smokeMode = SmokeMode.Bag;
            if (args[i] == "--smoke-bag-expanded") _smokeMode = SmokeMode.BagExpanded;
        }

        if (_welcomeMode && _smokeMode == SmokeMode.None)
        {
            _welcome = new WelcomeScreen();
            AddChild(_welcome);
            _welcome.Present(GameText.Load(_contentDir).Welcome, File.Exists(_savePath), ContinueGame, StartNewGame);
            return;
        }

        var failed = false;
        var world = _smokeMode == SmokeMode.None && File.Exists(_savePath)
            ? SimWorld.TryLoad(_savePath, _contentDir, out failed)
            : SimWorld.CreateNew(_contentDir);
        BeginPlay(world, failed);
    }

    private void ContinueGame()
    {
        var failed = false;
        var world = File.Exists(_savePath)
            ? SimWorld.TryLoad(_savePath, _contentDir, out failed)
            : SimWorld.CreateNew(_contentDir);
        BeginPlay(world, failed);
    }

    private void StartNewGame()
    {
        try
        {
            if (File.Exists(_savePath))
                File.Delete(_savePath);
        }
        catch (Exception ex) when (ex is IOException or UnauthorizedAccessException)
        {
            return;
        }

        BeginPlay(SimWorld.CreateNew(_contentDir), false);
    }

    private void BeginPlay(SimWorld world, bool loadFailed)
    {
        if (_playing) return;
        _world = world;
        if (_smokeMode == SmokeMode.None) _world.SavePath = _savePath;
        if (_welcome != null)
        {
            _welcome.Visible = false;
            _welcome.QueueFree();
            _welcome = null;
        }
        _playing = true;

        BuildAtmosphere();
        _outdoors = new Node3D { Name = "Outdoors" };
        AddChild(_outdoors);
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

        _bobber = _props.Model("Props/fx_bobber");
        AddChild(_bobber);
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
        _farmer = new FarmerView(_props, _world.Catalog);
        _body.AddChild(_farmer.Root);
        _body.Position = SimToWorld(_world.Pose.X, _world.Pose.Z);
        _body.Rotation = new Vector3(0, _world.Pose.Yaw, 0);
        AddChild(_body);

        _interior = new TentInterior { Visible = false };
        AddChild(_interior);
        BuildShade();
        if (_world.Indoors)
        {
            _body.Position = _interior.BedStand;
            ApplyIndoorVisibility();
        }

        _camera = new Camera3D
        {
            Projection = Camera3D.ProjectionType.Orthogonal,
            Size = 9.0f,
            Near = 0.5f,
            Far = 160f,
            Current = true,
        };
        _camera.RotationDegrees = new Vector3(-40, 0, 0);
        AddChild(_camera);
        FollowCamera();

        _ui = new UiRoot();
        AddChild(_ui);
        _ui.Hud.SlotSelected += SelectSlot;
        _ui.Hud.SlotQuickUsed += OnHotbarQuickUse;
        _ui.Hud.HandSlotClicked += OnHandSlotClicked;
        _ui.Hud.BagRequested += () => _ui.ToggleBag(_world);
        _ui.DialogueFinished += OnDialogueFinished;
        PresentAutoDialogue();
        _ui.Modals.SelectSlotRequested += SelectSlot;
        _ui.Modals.MoveSlotRequested += OnMoveSlot;
        _ui.Modals.MoveOneRequested += OnMoveOne;
        _ui.Modals.QuickMoveRequested += OnQuickMove;
        _ui.Modals.SortBagRequested += OnSortBag;
        _ui.Modals.EatSlotRequested += OnEatSlot;
        _ui.Modals.EquipPackSlotRequested += OnEquipPackSlot;
        _ui.Modals.UnequipPackRequested += OnUnequipPack;
        _ui.Modals.BuyRequested += OnBuyItem;
        _ui.Modals.SellRequested += OnSellItem;
        if (loadFailed) _ui.Toasts.Push(_world.Text.LoadFailed, IconKind.Alert, UiTheme.Berry);

        RefreshDynamic();
        ShowHeldTool();
    }

    public override void _Process(double delta)
    {
        if (!_playing)
        {
            _frames++;
            MaybeSaveShot();
            return;
        }

        _frames++;
        if (_smokeMode == SmokeMode.None)
            PresentAutoDialogue();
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
                ShowFailure(tick.Reason);
            else if (_world.Day > dayBefore)
                BeginWake(false);
        }

        TickShade((float)delta);

        TickFish(delta);
        TickParticles((float)delta);
        FollowCamera();
        UpdateWorldIndicators();
        if (_world.Revision != _seenRevision || _merchantShown != _world.MerchantPresent)
        {
            RefreshDynamic();
            _ui.Modals.RefreshActive(_world);
        }
        _ui.Hud.Refresh(_world, blocking, _ui.IsDialogueOpen);
        _farmer.UpdateMotion(_fish != FishPhase.None, _body.Velocity.LengthSquared() > 0.2f);
        if (_merchantAnimation != null)
        {
            var clip = _ui.IsDialogueOpen ? "talk" : "idle";
            if (_merchantAnimation.CurrentAnimation != clip) _merchantAnimation.Play(clip, 0.1);
        }
        ShowHeldTool();

        MaybeSaveShot();
    }

    private void MaybeSaveShot()
    {
        if (_shotPath == null || _frames != 24) return;
        var image = GetViewport().GetTexture().GetImage();
        image.SavePng(_shotPath);
        GetTree().Quit();
    }

    public override void _UnhandledInput(InputEvent @event)
    {
        if (!_playing) return;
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
                if (key.Keycode >= Key.Key1 && key.Keycode <= Key.Key9)
                    SelectSlot((int)(key.Keycode - Key.Key1));
            }
        }
        if (@event is InputEventMouseButton mouse && mouse.Pressed)
        {
            _mouseActive = true;
            if (mouse.ButtonIndex == MouseButton.Left && !_ui.IsBlockingWorld)
                Use(fromKeyboard: false);
            else if (!_ui.IsBlockingWorld && mouse.ButtonIndex == MouseButton.WheelUp)
                SelectSlot(_world.SelectedSlot - 1);
            else if (!_ui.IsBlockingWorld && mouse.ButtonIndex == MouseButton.WheelDown)
                SelectSlot(_world.SelectedSlot + 1);
        }
    }

    private void SelectSlot(int slot)
    {
        var count = Math.Max(1, _world.HotbarSlots);
        var index = ((slot % count) + count) % count;
        _world.SelectSlot(index);
        ShowHeldTool();
        _ui.Modals.RefreshActive(_world);
    }

    private void OnHandSlotClicked()
    {
        if (_world.HeldStack != null)
        {
            for (var i = 0; i < _world.HotbarSlots; i++)
            {
                if (_world.Bag.Slot(i) == null)
                {
                    SelectSlot(i);
                    return;
                }
            }
            return;
        }

        for (var i = 0; i < _world.HotbarSlots; i++)
        {
            if (_world.Bag.Slot(i) != null)
            {
                SelectSlot(i);
                return;
            }
        }
    }

    private void OnHotbarQuickUse(int slot)
    {
        SelectSlot(slot);
        var stack = _world.Bag.Slot(slot);
        if (stack == null) return;
        var def = _world.Catalog.Find(stack.Id);
        if (def == null) return;
        if (def.TryGet<FoodBehavior>(out _))
        {
            if (_world.Stamina >= _world.StaminaMax)
            {
                _ui.Hud.Cue(HudCue.Stamina, denied: false, gain: true);
                return;
            }
            OnEatSlot(slot);
            return;
        }
        if (def.TryGet<BackpackBehavior>(out _))
            OnEquipPackSlot(slot);
    }

    private void OnMoveSlot(int from, int to)
    {
        _world.MoveSlot(from, to);
        ShowHeldTool();
        _ui.Modals.RefreshActive(_world);
    }

    private void OnMoveOne(int from, int to)
    {
        _world.MoveOneFromSlot(from, to);
        ShowHeldTool();
        _ui.Modals.RefreshActive(_world);
    }

    private void OnQuickMove(int slot)
    {
        _world.QuickMoveSlot(slot);
        ShowHeldTool();
        _ui.Modals.RefreshActive(_world);
    }

    private void OnSortBag()
    {
        _world.SortBag();
        ShowHeldTool();
        _ui.Modals.RefreshActive(_world);
    }

    private void OnEquipPackSlot(int slot)
    {
        var res = _world.EquipPackSlot(slot);
        if (!res.Ok)
        {
            ShowFailure(res.Reason);
            _ui.Modals.CuePackSlotDenied();
        }
        ShowHeldTool();
        _ui.Modals.RefreshActive(_world);
    }

    private void OnUnequipPack()
    {
        var res = _world.UnequipPack();
        if (!res.Ok)
        {
            ShowFailure(res.Reason);
            _ui.Modals.CuePackSlotDenied();
            if (res.Reason == RejectReason.InventoryFull)
                _ui.Toasts.Push(_world.Text.Prompts.PackUnequipBlocked, IconKind.Bag, UiTheme.Berry);
        }
        ShowHeldTool();
        _ui.Modals.RefreshActive(_world);
    }

    private void ShowHeldTool()
    {
        _farmer.ShowHeld(_world.HeldDef?.Id, !string.IsNullOrEmpty(_world.EquippedPackId));
    }

    private string HeldAction()
    {
        var stack = _world.Bag.Slot(_world.SelectedSlot);
        if (stack != null && _world.Catalog.Find(stack.Id) is { } def && def.TryGet<ToolBehavior>(out var tool))
            return tool.Action;
        return "";
    }

    private bool HoldingSeed()
    {
        var stack = _world.Bag.Slot(_world.SelectedSlot);
        return stack != null && _world.Catalog.Find(stack.Id) is { } def && def.TryGet<SeedBehavior>(out _);
    }

    private void Move(float delta)
    {
        var input = Vector3.Zero;
        if (Input.IsPhysicalKeyPressed(Key.W) || Input.IsPhysicalKeyPressed(Key.Up)) input.Z -= 1f;
        if (Input.IsPhysicalKeyPressed(Key.S) || Input.IsPhysicalKeyPressed(Key.Down)) input.Z += 1f;
        if (Input.IsPhysicalKeyPressed(Key.D) || Input.IsPhysicalKeyPressed(Key.Right)) input.X += 1f;
        if (Input.IsPhysicalKeyPressed(Key.A) || Input.IsPhysicalKeyPressed(Key.Left)) input.X -= 1f;
        if (_shadePhase != ShadePhase.Idle)
        {
            _body.Velocity = Vector3.Zero;
            _body.MoveAndSlide();
            return;
        }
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
            return;

        if (_shadePhase != ShadePhase.Idle) return;
        if (_world.Indoors)
        {
            UseInside();
            return;
        }

        var playerCell = PlayerCell();
        if (fromKeyboard && playerCell == SimWorld.TentCell)
        {
            TryEnterTent();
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
                return;
            }
            target = mouseCell;
        }

        PerformOnCell(playerCell, target);
    }

    private void PerformOnCell(Cell playerCell, Cell cell)
    {
        var prevDay = _world.Day;

        if (cell != playerCell) FaceCell(cell);

        if (cell == SimWorld.TentCell)
        {
            if (playerCell == SimWorld.TentCell)
                TryEnterTent();
            return;
        }

        if (cell == SimWorld.BoatCell && _world.MerchantPresent)
        {
            TriggerSwing();
            var talk = _world.Talk(cell);
            if (talk.Ok && talk.Lines.Count > 0)
            {
                _autoDialogueId = null;
                _merchantTalkId = talk.TalkId;
                _openShopAfterDialogue = talk.OpenShop;
                _ui.StartDialogue(_world.Text.Prompts.MerchantName, talk.Lines, _world.Text.Continue);
            }
            else if (!talk.Ok)
                ShowFailure(talk.Reason);
            return;
        }

        var terrain = _world.TerrainAt(cell);
        if (terrain == Terrain.Bush)
        {
            TriggerSwing();
            if (!_world.FruitReady(cell))
                return;
            var forage = _world.Forage(cell);
            if (forage.Ok)
            {
                SpawnBurst(Center(cell) + new Vector3(0, 0.35f, 0), Palette.Berry, 6);
                CheckRollover(prevDay, forage);
            }
            else
            {
                ShowFailure(forage.Reason);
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
                CheckRollover(prevDay, harvest);
            }
            else
            {
                ShowFailure(harvest.Reason);
            }
            return;
        }

        if (terrain == Terrain.Soil)
        {
            if (HandleSoilAction(cell, prevDay))
                return;
        }

        if (terrain is Terrain.Fishing or Terrain.Water)
        {
            if (HeldAction() == "fish")
            {
                var fishTarget = cell;
                if (terrain == Terrain.Water)
                {
                    if (InReach(playerCell, SimWorld.FishingCell))
                        fishTarget = SimWorld.FishingCell;
                    else
                        return;
                }
                FaceCell(fishTarget);
                var cast = _world.BeginFishing(fishTarget);
                if (cast.Ok && _world.IsFishing)
                {
                    _farmer.PlayAction("fish_cast");
                    StartFish();
                    SpawnBurst(FishBobberHome(), Palette.Sea, 6);
                }
                else if (cast.Fainted || _world.Day > prevDay)
                {
                    BeginWake(cast.FirstFaint);
                }
                else if (!cast.Ok)
                {
                    ShowFailure(cast.Reason);
                }
                return;
            }
        }

        if (TryUseHeldItemInWorld())
            return;

        TriggerSwing();
    }

    private bool TryUseHeldItemInWorld()
    {
        var def = _world.HeldDef;
        if (def == null) return false;
        if (def.TryGet<FoodBehavior>(out _))
        {
            if (_world.Stamina >= _world.StaminaMax)
            {
                _ui.Hud.Cue(HudCue.Stamina, denied: false, gain: true);
                return true;
            }
            OnEatSlot(_world.SelectedSlot);
            return true;
        }
        if (def.TryGet<BackpackBehavior>(out _))
        {
            OnEquipPackSlot(_world.SelectedSlot);
            return true;
        }
        return false;
    }

    private bool HandleSoilAction(Cell cell, int prevDay)
    {
        var action = HeldAction();
        if (action == "till" && !_world.IsTilled(cell))
        {
            TriggerSwing();
            var till = _world.Till(cell);
            if (till.Ok)
            {
                SpawnBurst(Center(cell) + new Vector3(0, 0.12f, 0), Palette.Dirt, 7);
                CheckRollover(prevDay, till);
            }
            else
            {
                ShowFailure(till.Reason);
            }
            return true;
        }

        if (HoldingSeed() && _world.IsTilled(cell) && !_world.HasCrop(cell))
        {
            PlantSeedOnCell(cell, prevDay);
            return true;
        }

        if (action == "water")
        {
            if (!_world.IsTilled(cell) || _world.IsWatered(cell))
                return true;
            TriggerSwing();
            var water = _world.Water(cell);
            if (water.Ok)
            {
                SpawnBurst(Center(cell) + new Vector3(0, 0.16f, 0), Palette.Sea, 8);
                CheckRollover(prevDay, water);
            }
            else
            {
                ShowFailure(water.Reason);
            }
            return true;
        }

        return false;
    }

    private void PlantSeedOnCell(Cell cell, int prevDay)
    {
        TriggerSwing();
        var plant = _world.Plant(cell);
        if (plant.Ok)
        {
            SpawnBurst(Center(cell) + new Vector3(0, 0.16f, 0), Palette.LeafLight, 6);
            CheckRollover(prevDay, plant);
        }
        else
        {
            ShowFailure(plant.Reason);
        }
    }

    private void TryEnterTent()
    {
        SyncPoseToSim();
        var enter = _world.EnterTent();
        if (!enter.Ok)
        {
            ShowFailure(enter.Reason);
            return;
        }

        ShadeThen(PlaceJustInside);
    }

    private void TryLeaveTent()
    {
        ShadeThen(() =>
        {
            var left = _world.ExitTent();
            if (!left.Ok)
            {
                ShowFailure(left.Reason);
                return;
            }

            _body.Position = Center(new Cell(5, 6));
            _body.Velocity = Vector3.Zero;
            _body.Rotation = Vector3.Zero;
            SyncPoseToSim();
            ApplyIndoorVisibility();
        });
    }

    private void TrySleepInBed()
    {
        SyncPoseToSim();
        var sleep = _world.Sleep();
        if (sleep.Ok)
            BeginWake(false);
        else
            ShowFailure(sleep.Reason);
    }

    private void UseInside()
    {
        var pos = _body.Position;
        if (TentInterior.Near(pos, _interior.BedStand))
            TrySleepInBed();
        else if (TentInterior.Near(pos, _interior.ExitPoint))
            TryLeaveTent();
    }

    private void CheckRollover(int prevDay, CommandResult result)
    {
        if (result.Fainted || _world.Day > prevDay)
            BeginWake(result.FirstFaint);
    }

    private void BeginWake(bool firstFaint)
    {
        if (_shadePhase != ShadePhase.Idle) return;
        ShadeThen(() =>
        {
            _body.Position = _interior.BedStand;
            _body.Velocity = Vector3.Zero;
            _body.Rotation = Vector3.Zero;
            SyncPoseToSim();
            ApplyIndoorVisibility();
            SpawnBurst(_body.Position + new Vector3(0, 0.7f, 0), new Color("#FFF1C9"), 8);
        }, firstFaint ? _world.Text.FaintHint : null);
    }

    private void PlaceJustInside()
    {
        _body.Position = _interior.Spawn;
        _body.Velocity = Vector3.Zero;
        _body.Rotation = new Vector3(0, Mathf.Pi, 0);
        SyncPoseToSim();
        ApplyIndoorVisibility();
    }

    private void ApplyIndoorVisibility()
    {
        var inside = _world.Indoors;
        _outdoors.Visible = !inside;
        _dynamic.Visible = !inside;
        _interior.Visible = inside;
        if (inside) _selectionFrame.Visible = false;
    }

    private void ShadeThen(Action atBlack, string? hold = null)
    {
        _shadeAction = atBlack;
        _shadeHold = hold;
        _shadeLabel.Text = hold ?? "";
        _shadeLabel.Visible = false;
        _shade.Visible = true;
        _shade.MouseFilter = Control.MouseFilterEnum.Stop;
        _shadePhase = ShadePhase.Out;
        _shadeTime = 0f;
    }

    private void TickShade(float delta)
    {
        if (_shadePhase == ShadePhase.Idle) return;
        _shadeTime += delta;
        const float fade = 0.28f;
        if (_shadePhase == ShadePhase.Out)
        {
            var alpha = Mathf.Clamp(_shadeTime / fade, 0f, 1f);
            _shade.Color = new Color(0, 0, 0, alpha);
            if (alpha < 1f) return;
            _shadeAction?.Invoke();
            _shadeAction = null;
            _shadeTime = 0f;
            if (!string.IsNullOrEmpty(_shadeHold))
            {
                _shadeLabel.Visible = true;
                _shadePhase = ShadePhase.Hold;
            }
            else
            {
                _shadePhase = ShadePhase.In;
            }
            return;
        }

        if (_shadePhase == ShadePhase.Hold)
        {
            if (_shadeTime < 1.15f) return;
            _shadeLabel.Visible = false;
            _shadePhase = ShadePhase.In;
            _shadeTime = 0f;
            return;
        }

        var fadeIn = 1f - Mathf.Clamp(_shadeTime / fade, 0f, 1f);
        _shade.Color = new Color(0, 0, 0, fadeIn);
        if (fadeIn > 0f) return;
        _shade.Visible = false;
        _shade.MouseFilter = Control.MouseFilterEnum.Ignore;
        _shadePhase = ShadePhase.Idle;
    }

    private void BuildShade()
    {
        _shadeLayer = new CanvasLayer { Layer = 40 };
        _shade = new ColorRect
        {
            Color = new Color(0, 0, 0, 0),
            AnchorRight = 1,
            AnchorBottom = 1,
            MouseFilter = Control.MouseFilterEnum.Ignore,
            Visible = false,
        };
        _shadeLabel = new Label
        {
            HorizontalAlignment = HorizontalAlignment.Center,
            VerticalAlignment = VerticalAlignment.Center,
            AnchorRight = 1,
            AnchorBottom = 1,
            Visible = false,
        };
        _shadeLabel.AddThemeFontSizeOverride("font_size", 22);
        _shadeLabel.AddThemeColorOverride("font_color", Colors.White);
        _shadeLayer.AddChild(_shade);
        _shadeLayer.AddChild(_shadeLabel);
        AddChild(_shadeLayer);
    }

    private void OnBuyItem(string itemId)
    {
        var res = _world.Buy(itemId, 1);
        if (!res.Ok)
            ShowFailure(res.Reason);
        _ui.Modals.RefreshActive(_world);
    }

    private void OnSellItem(string itemId, int count)
    {
        var res = _world.Sell(itemId, count);
        if (!res.Ok)
            ShowFailure(res.Reason);
        _ui.Modals.RefreshActive(_world);
    }

    private void OnEatSlot(int slot)
    {
        var res = _world.EatSlot(slot);
        if (res.Ok)
            SpawnBurst(_body.GlobalPosition + new Vector3(0, 0.8f, 0), Palette.LeafLight, 6);
        else
            ShowFailure(res.Reason);
        _ui.Modals.RefreshActive(_world);
    }

    private void ShowFailure(RejectReason reason)
    {
        switch (reason)
        {
            case RejectReason.NotEnoughStamina:
                _ui.Hud.Cue(HudCue.Stamina, denied: true);
                break;
            case RejectReason.NotEnoughGold:
                _ui.Hud.Cue(HudCue.Gold, denied: true);
                break;
            case RejectReason.MissingSeed:
            case RejectReason.MissingItem:
            case RejectReason.InventoryFull:
                _ui.Hud.Cue(HudCue.Hotbar, denied: true);
                break;
            case RejectReason.SaveFailed:
                _ui.Toasts.Push(_world.Text.SaveFailed, IconKind.Alert, UiTheme.Berry);
                break;
        }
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
        _farmer.PlayAction("fish_pull");
        if (result.Ok && hooked)
            SpawnBurst(spot + new Vector3(0, 0.15f, 0), Palette.Sea, 9);
        else if (!result.Ok)
            ShowFailure(result.Reason);
    }

    private void UpdateWorldIndicators()
    {
        _badgeBuffer.Clear();
        var p = _world.Text.Prompts;
        var blocking = _ui.IsBlockingWorld;

        if (_world.Indoors)
        {
            _selectionFrame.Visible = false;
            if (TentInterior.Near(_body.Position, _interior.BedStand))
            {
                _badgeBuffer.Add(new WorldBadgeSpec(
                    "bed",
                    _interior.BedStand + new Vector3(0, 0.7f, 0),
                    p.Sleep,
                    UiTheme.Terracotta,
                    IconKind.Tent,
                    KeyHint: p.KeyUse,
                    Pulse: false,
                    DarkBg: true));
            }
            else if (TentInterior.Near(_body.Position, _interior.ExitPoint))
            {
                _badgeBuffer.Add(new WorldBadgeSpec(
                    "exit",
                    _interior.ExitPoint + new Vector3(0, 0.7f, 0),
                    p.LeaveTent,
                    UiTheme.Terracotta,
                    IconKind.Tent,
                    KeyHint: p.KeyUse,
                    Pulse: false,
                    DarkBg: true));
            }

            _ui.Indicators.SyncBadges(_camera, _badgeBuffer, blocking);
            return;
        }

        if (_world.MerchantPresent)
        {
            var boatWorld = Center(SimWorld.BoatCell) + new Vector3(0.1f, 1.65f, 0);
            if (_world.OpeningSeen && Chebyshev(PlayerCell(), SimWorld.BoatCell) <= 4)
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
                p.EnterTent,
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
        _selectionFrame.Position = Center(cell) + Vector3.Up * (_world.IsTilled(cell) ? 0.136f : 0.075f);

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
                Center(cell) + Vector3.Up * (cell == SimWorld.BoatCell ? 1.65f : _world.HasCrop(cell) ? 0.7f : 0.48f),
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
        actionable = true;
        icon = null;

        if (cell == SimWorld.TentCell)
        {
            icon = IconKind.Tent;
            if (player == SimWorld.TentCell) return p.EnterTent;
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
            if (_world.FruitReady(cell)) return p.Forage;
            actionable = false;
            return p.BushRegrow;
        }
        if (_world.HasCrop(cell) && _world.GrowthAt(cell) >= _world.TaroGrowthDays)
        {
            icon = IconKind.Taro;
            return p.Harvest;
        }

        if (terrain == Terrain.Soil)
        {
            var action = HeldAction();
            if (action == "till" && !_world.IsTilled(cell))
            {
                icon = IconKind.Hoe;
                return p.Till;
            }
            if (HoldingSeed() && _world.IsTilled(cell) && !_world.HasCrop(cell))
            {
                icon = IconKind.Seed;
                return p.Plant;
            }
            if (HoldingSeed() && !_world.IsTilled(cell))
            {
                actionable = false;
                icon = IconKind.Hoe;
                return p.NeedHoeHint;
            }
            if (action == "water" && _world.IsTilled(cell) && !_world.IsWatered(cell))
            {
                icon = IconKind.Can;
                return p.Water;
            }
            if (action == "water" && !_world.IsTilled(cell))
            {
                actionable = false;
                icon = IconKind.Hoe;
                return _world.Text.Feedback.TillFirst;
            }
            if (_world.IsTilled(cell) && !_world.HasCrop(cell) && action == "till")
            {
                actionable = false;
                icon = IconKind.Seed;
                return p.NeedSeedHint;
            }
            if (_world.HasCrop(cell))
            {
                actionable = false;
                icon = IconKind.Taro;
                var cropDays = _world.TaroGrowthDays;
                var growth = _world.GrowthAt(cell);
                return _world.IsWatered(cell)
                    ? string.Format(_world.Text.Feedback.CropWatered, growth, cropDays)
                    : string.Format(_world.Text.Feedback.CropNeedsWater, growth, cropDays);
            }
        }

        if (terrain is Terrain.Fishing or Terrain.Water)
        {
            icon = IconKind.Rod;
            if (HeldAction() == "fish" && (terrain == Terrain.Fishing || InReach(player, SimWorld.FishingCell)))
                return p.Fish;
            actionable = false;
            return HeldAction() == "fish" ? _world.Text.Feedback.FishAtPier : _world.Text.Feedback.UseRodToFish;
        }

        if (_world.HeldDef is { } held)
        {
            if (held.TryGet<FoodBehavior>(out _) && _world.Stamina < _world.StaminaMax)
            {
                icon = ItemIcons.Resolve(held.Icon);
                return string.Format(p.EatInHand, held.Name);
            }
            if (held.TryGet<BackpackBehavior>(out _))
            {
                icon = ItemIcons.Resolve(held.Icon);
                return string.Format(p.EquipInHand, held.Name);
            }
        }

        actionable = false;
        return "";
    }

    private void PresentAutoDialogue()
    {
        if (_ui.IsDialogueOpen || _fish != FishPhase.None) return;
        var auto = _world.TakeAutoDialogue();
        if (auto == null) return;
        _autoDialogueId = auto.Id;
        _openShopAfterDialogue = false;
        _ui.StartDialogue(_world.Text.Prompts.MerchantName, auto.Lines, _world.Text.Continue);
    }

    private void OnDialogueFinished()
    {
        if (_autoDialogueId != null)
        {
            var id = _autoDialogueId;
            _autoDialogueId = null;
            _world.CompleteAutoDialogue(id);
            PresentAutoDialogue();
            return;
        }

        if (_merchantTalkId != null)
        {
            var id = _merchantTalkId;
            _merchantTalkId = null;
            _world.CompleteMerchantTalk(id);
        }

        if (_openShopAfterDialogue && _world.MerchantPresent)
            _ui.OpenShop(_world);
        _openShopAfterDialogue = false;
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

    private void TriggerSwing() => _farmer.PlayAction("swing");

    private void TickParticles(float delta)
    {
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
                var plot = _props.Plot(_world.IsTilled(cell), _world.IsWatered(cell));
                plot.Position = Center(cell) + Vector3.Up * 0.032f;
                _dynamic.AddChild(plot);
                if (_world.HasCrop(cell))
                {
                    var crop = _props.Crop(_world.GrowthAt(cell));
                    crop.Position = Center(cell) + Vector3.Up * 0.108f;
                    _dynamic.AddChild(crop);
                }
            }
        foreach (var bush in SimWorld.Bushes)
        {
            var node = _props.Bush(_world.FruitReady(bush));
            node.Position = Center(bush) + Vector3.Up * 0.028f;
            _dynamic.AddChild(node);
        }
        var tent = _props.Model("Props/prop_tent");
        tent.Position = Center(SimWorld.TentCell) + Vector3.Up * 0.028f;
        _dynamic.AddChild(tent);
        _merchantAnimation = null;
        if (_world.MerchantPresent)
        {
            var boat = _props.Boat(out _merchantAnimation);
            boat.Position = Center(SimWorld.BoatCell) + new Vector3(0, 0.02f, 0.43f);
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
            AmbientLightColor = new Color("#E2EBFF"),
            AmbientLightEnergy = 0.45f,
            TonemapMode = Godot.Environment.ToneMapper.Filmic,
            TonemapExposure = 0.68f,
            TonemapWhite = 1.65f,
            SsaoEnabled = true,
            SsaoRadius = 0.32f,
            SsaoIntensity = 2.3f,
            SsaoLightAffect = 0.42f,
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
        AddMesh(new PlaneMesh { Size = new Vector2(44, 22) }, Clay.WaterMat(), new Vector3(10f, 0.025f, 23.5f));
        AddMesh(new PlaneMesh { Size = new Vector2(40, 22) }, Clay.Mat(new Color("#416A52")), new Vector3(10f, 0.01f, 2f));
        // 96 texels per metre. The centre of the 4x4 bed is (10, 6) on this plane.
        var island = new StandardMaterial3D
        {
            AlbedoTexture = GD.Load<Texture2D>("res://Assets/Textures/Environment/tex_island_ground.png"),
            Roughness = 1f,
            MetallicSpecular = 0.12f,
        };
        AddMesh(new PlaneMesh { Size = new Vector2(2048f / 96f, 16f) }, island, new Vector3(10, 0.02f, 5.25f));

        var pier = _props.Model("Props/prop_fishing_pier");
        pier.Position = Center(SimWorld.FishingCell);
        _outdoors.AddChild(pier);

        for (var i = 0; i < 7; i++)
        {
            var shell = _props.Model("Environment/env_beach_deco");
            shell.Position = new Vector3(3.2f + i * 1.8f, 0.02f, 11.6f + (i % 2) * 0.55f);
            shell.Rotation = Vector3.Up * (i * 2.4f);
            shell.Scale = Vector3.One * (0.7f + (i % 3) * 0.15f);
            _outdoors.AddChild(shell);
        }
    }

    private void BuildTrees()
    {
        // Jitter the silhouettes without changing the grid or the fishing RNG.
        var grove = new RandomNumberGenerator { Seed = 4061 };
        for (var x = 0; x < SimWorld.Width; x++)
            for (var y = 0; y < SimWorld.Height; y++)
            {
                var cell = new Cell(x, y);
                if (_world.TerrainAt(cell) != Terrain.Tree) continue;
                var tree = _props.Tree(grove.Randf());
                tree.Position = Center(cell) + new Vector3(grove.RandfRange(-0.08f, 0.08f), 0, grove.RandfRange(-0.08f, 0.08f));
                tree.Rotation = Vector3.Up * grove.RandfRange(0f, Mathf.Tau);
                tree.Scale = Vector3.One * grove.RandfRange(0.94f, 1.04f);
                _outdoors.AddChild(tree);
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
                _outdoors.AddChild(body);
            }
    }

    private void RunSmokeStep()
    {
        if (_smokeMode != SmokeMode.Dialogue && _autoDialogueId != null && _ui.IsDialogueOpen && _frames <= 4)
        {
            _ui.AdvanceDialogue();
            return;
        }

        if (_smokeMode == SmokeMode.Shop)
        {
            if (_frames == 6)
            {
                _body.Position = Center(new Cell(12, 4));
                SyncPoseToSim();
                _world.Debug.GiveItem("fruit", 2);
                _world.Debug.GiveItem("taro", 1);
                _world.Debug.AddGold(30);
                PerformOnCell(new Cell(12, 4), SimWorld.BoatCell);
            }
            else if (_frames == 7)
            {
                _ui.AdvanceDialogue();
            }
        }
        else if (_smokeMode == SmokeMode.FarmActions)
        {
            if (_frames == 8)
            {
                _ui.HandleEscape();
                _body.Position = Center(new Cell(9, 7));
                _body.Rotation = new Vector3(0, Mathf.Pi, 0);
                SyncPoseToSim();
                FollowCamera();
                SelectSlot(0);
                PerformOnCell(new Cell(9, 7), new Cell(9, 8));
                SelectSlot(SlotHolding("taro_seed"));
                PerformOnCell(new Cell(9, 7), new Cell(9, 8));
                PerformOnCell(new Cell(9, 7), new Cell(10, 8));
            }
            else if (_frames == 14)
            {
                SelectSlot(SlotHolding("watering_can"));
                PerformOnCell(new Cell(9, 7), new Cell(9, 8));
                SelectSlot(0);
                FaceCell(new Cell(10, 8));
            }
        }
        else if (_smokeMode == SmokeMode.Bag && _frames == 6)
        {
            _world.Debug.GiveItem("fruit", 2);
            _world.Debug.GiveItem("satchel", 1);
            SelectSlot(SlotHolding("taro_seed"));
            _ui.ToggleBag(_world);
        }
        else if (_smokeMode == SmokeMode.BagExpanded && _frames == 6)
        {
            _world.Debug.GiveItem("satchel", 1);
            _world.Debug.EquipPack("satchel");
            _world.Debug.GiveItem("fruit", 2);
            _world.Debug.GiveItem("fish", 1);
            _world.Debug.GiveItem("taro", 3);
            _world.QuickMoveSlot(SlotHolding("taro_seed"));
            SelectSlot(SlotHolding("watering_can"));
            _ui.ToggleBag(_world);
        }
    }

    private void AddMesh(Mesh mesh, Material material, Vector3 at)
    {
        _outdoors.AddChild(new MeshInstance3D { Mesh = mesh, MaterialOverride = material, Position = at });
    }

    private static Vector3 SimToWorld(float sx, float sz) => new(sx, 0f, SimWorld.Height - sz);
    private static Vector3 Center(Cell cell) => new(cell.X + 0.5f, 0f, SimWorld.Height - cell.Y - 0.5f);
    private static Cell WorldToCell(float wx, float wz) =>
        new(Mathf.FloorToInt(wx), Mathf.FloorToInt(SimWorld.Height - wz));
    private static Vector3 FishBobberHome() => Center(SimWorld.FishingCell) + new Vector3(0, 0.035f, 0.86f);
    private static int Chebyshev(Cell a, Cell b) => Math.Max(Math.Abs(a.X - b.X), Math.Abs(a.Y - b.Y));
    private int SlotHolding(string id)
    {
        for (var i = 0; i < _world.HotbarSlots; i++)
            if (_world.Bag.Slot(i)?.Id == id)
                return i;
        return 0;
    }

    private static bool InReach(Cell a, Cell b) => Chebyshev(a, b) <= 1;
    private static bool InMap(Cell c) => c.X is >= 0 and < SimWorld.Width && c.Y is >= 0 and < SimWorld.Height;

    private enum FishPhase { None, Wait, Bite }
    private enum ShadePhase { Idle, Out, Hold, In }
    private enum SmokeMode { None, Dialogue, Shop, FarmActions, Bag, BagExpanded }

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
