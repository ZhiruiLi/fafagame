using Godot;

namespace Fafagame.View;

public partial class TentInterior : Node3D
{
    public static readonly Vector3 Origin = new(80f, 0f, 8f);

    public Vector3 Spawn { get; private set; }
    public Vector3 BedStand { get; private set; }
    public Vector3 ExitPoint { get; private set; }

    public override void _Ready()
    {
        Position = Origin;
        Clay.Box(this, new Vector3(4.4f, 0.08f, 3.6f), Palette.Sand, new Vector3(0, 0.04f, 0));
        Clay.Box(this, new Vector3(4.4f, 1.7f, 0.14f), Palette.Sail, new Vector3(0, 0.9f, -1.75f));
        Clay.Box(this, new Vector3(0.14f, 1.7f, 3.6f), Palette.Sail, new Vector3(-2.15f, 0.9f, 0));
        Clay.Box(this, new Vector3(0.14f, 1.7f, 3.6f), Palette.Sail, new Vector3(2.15f, 0.9f, 0));
        Clay.Box(this, new Vector3(1.4f, 1.7f, 0.14f), Palette.Sail, new Vector3(-1.45f, 0.9f, 1.75f));
        Clay.Box(this, new Vector3(1.4f, 1.7f, 0.14f), Palette.Sail, new Vector3(1.45f, 0.9f, 1.75f));
        Clay.Box(this, new Vector3(1.35f, 0.28f, 0.75f), Palette.Clay, new Vector3(0, 0.22f, -1.05f));
        Clay.Box(this, new Vector3(1.2f, 0.08f, 0.58f), Palette.Sail, new Vector3(0, 0.4f, -1.05f));
        Clay.Box(this, new Vector3(0.7f, 0.05f, 0.7f), Palette.Dirt, new Vector3(0, 0.1f, 1.15f));

        AddWall(new Vector3(0, 0.9f, -1.75f), new Vector3(4.4f, 1.7f, 0.14f));
        AddWall(new Vector3(-2.15f, 0.9f, 0), new Vector3(0.14f, 1.7f, 3.6f));
        AddWall(new Vector3(2.15f, 0.9f, 0), new Vector3(0.14f, 1.7f, 3.6f));
        AddWall(new Vector3(-1.45f, 0.9f, 1.75f), new Vector3(1.4f, 1.7f, 0.14f));
        AddWall(new Vector3(1.45f, 0.9f, 1.75f), new Vector3(1.4f, 1.7f, 0.14f));
        AddWall(new Vector3(0, 0.9f, 1.75f), new Vector3(1.5f, 1.7f, 0.14f));

        BedStand = Origin + new Vector3(0, 0, -0.7f);
        ExitPoint = Origin + new Vector3(0, 0, 1.15f);
        Spawn = Origin + new Vector3(0, 0, 0.35f);
    }

    public static bool Near(Vector3 player, Vector3 point)
    {
        var dx = player.X - point.X;
        var dz = player.Z - point.Z;
        return dx * dx + dz * dz < 0.75f * 0.75f;
    }

    private void AddWall(Vector3 at, Vector3 size)
    {
        var body = new StaticBody3D { Position = at };
        body.AddChild(new CollisionShape3D { Shape = new BoxShape3D { Size = size } });
        AddChild(body);
    }
}
