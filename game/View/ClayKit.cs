using Godot;

namespace Fafagame.View;

public static class Palette
{
    public static readonly Color Sand = new("#E6C99A");
    public static readonly Color Leaf = new("#6FA86A");
    public static readonly Color LeafDeep = new("#4E7A4C");
    public static readonly Color LeafLight = new("#8FBF78");
    public static readonly Color Sea = new("#4C8DAB");
    public static readonly Color SeaDeep = new("#2E6C8A");
    public static readonly Color Clay = new("#D4845A");
    public static readonly Color Dirt = new("#8C5A3C");
    public static readonly Color DirtWet = new("#5E4638");
    public static readonly Color Skin = new("#F2D2B6");
    public static readonly Color SkinShade = new("#E0B292");
    public static readonly Color Ink = new("#3A2A28");
    public static readonly Color Blush = new("#E7A090");
    public static readonly Color Grass = new("#C4D39A");
    public static readonly Color Trunk = new("#8A5A3A");
    public static readonly Color Sail = new("#F4E2C4");
    public static readonly Color Berry = new("#E06A4A");
}

public static class Clay
{
    private static Shader? _clay;
    private static Shader? _water;

    public static ShaderMaterial Mat(Color color, float wrap = 0.55f)
    {
        _clay ??= GD.Load<Shader>("res://View/clay.gdshader");
        var mat = new ShaderMaterial { Shader = _clay };
        mat.SetShaderParameter("albedo", color);
        mat.SetShaderParameter("wrap", wrap);
        return mat;
    }

    public static ShaderMaterial WaterMat()
    {
        _water ??= GD.Load<Shader>("res://View/water.gdshader");
        var mat = new ShaderMaterial { Shader = _water };
        mat.SetShaderParameter("deep", Palette.SeaDeep);
        mat.SetShaderParameter("shallow", new Color("#8EC9D4"));
        return mat;
    }

    public static MeshInstance3D Ball(Node parent, float radius, Color color, Vector3 at, Vector3? scale = null)
    {
        var node = new MeshInstance3D
        {
            Mesh = new SphereMesh
            {
                Radius = radius,
                Height = radius * 2f,
                RadialSegments = 24,
                Rings = 16,
            },
            MaterialOverride = Mat(color),
            Position = at,
        };
        if (scale is Vector3 value) node.Scale = value;
        parent.AddChild(node);
        return node;
    }

    public static MeshInstance3D Cylinder(Node parent, float radius, float height, Color color, Vector3 at, Vector3? scale = null)
    {
        var node = new MeshInstance3D
        {
            Mesh = new CylinderMesh
            {
                TopRadius = radius,
                BottomRadius = radius,
                Height = height,
                RadialSegments = 18,
            },
            MaterialOverride = Mat(color),
            Position = at,
        };
        if (scale is Vector3 value) node.Scale = value;
        parent.AddChild(node);
        return node;
    }

    public static MeshInstance3D Cone(Node parent, float radius, float height, Color color, Vector3 at)
    {
        var node = new MeshInstance3D
        {
            Mesh = new CylinderMesh
            {
                TopRadius = 0.02f,
                BottomRadius = radius,
                Height = height,
                RadialSegments = 18,
            },
            MaterialOverride = Mat(color),
            Position = at,
        };
        parent.AddChild(node);
        return node;
    }

    public static MeshInstance3D Capsule(Node parent, float radius, float height, Color color, Vector3 at)
    {
        var node = new MeshInstance3D
        {
            Mesh = new CapsuleMesh { Radius = radius, Height = height, RadialSegments = 16, Rings = 6 },
            MaterialOverride = Mat(color),
            Position = at,
        };
        parent.AddChild(node);
        return node;
    }

    public static MeshInstance3D Box(Node parent, Vector3 size, Color color, Vector3 at)
    {
        var node = new MeshInstance3D
        {
            Mesh = new BoxMesh { Size = size },
            MaterialOverride = Mat(color, 0.35f),
            Position = at,
        };
        parent.AddChild(node);
        return node;
    }
}
