shader_type spatial;
render_mode cull_disabled, specular_schlick_ggx;

uniform vec4 deep : source_color = vec4(0.22, 0.48, 0.62, 1.0);
uniform vec4 shallow : source_color = vec4(0.45, 0.75, 0.82, 1.0);

void vertex() {
	VERTEX.y += sin(VERTEX.x * 1.6 + TIME * 1.3) * 0.045;
	VERTEX.y += sin(VERTEX.z * 1.25 + TIME * 0.9) * 0.03;
}

void fragment() {
	float band = 0.5 + 0.5 * sin(UV.x * 18.0 + TIME * 1.4);
	ALBEDO = mix(deep.rgb, shallow.rgb, band * 0.35 + UV.y * 0.25);
	ROUGHNESS = 0.16;
	SPECULAR = 0.7;
	ALPHA = 0.94;
}
