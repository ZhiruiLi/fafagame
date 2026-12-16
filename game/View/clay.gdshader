shader_type spatial;
render_mode diffuse_burley, specular_schlick_ggx;

uniform vec4 albedo : source_color = vec4(0.9, 0.7, 0.5, 1.0);
uniform float wrap : hint_range(0.0, 1.0) = 0.55;

void fragment() {
	ALBEDO = albedo.rgb;
	ROUGHNESS = 0.62;
	SPECULAR = 0.35;
}

void light() {
	float ndotl = dot(NORMAL, LIGHT);
	float wrapped = clamp((ndotl + wrap) / (1.0 + wrap), 0.0, 1.0);
	float broad = smoothstep(0.15, 0.85, wrapped);
	float crest = smoothstep(0.72, 0.95, wrapped);
	DIFFUSE_LIGHT += (0.22 + broad * 0.62 + crest * 0.28) * ATTENUATION * LIGHT_COLOR * albedo.rgb;
	float rim = pow(1.0 - clamp(dot(NORMAL, VIEW), 0.0, 1.0), 2.4);
	DIFFUSE_LIGHT += rim * albedo.rgb * LIGHT_COLOR * 0.22 * ATTENUATION;
}
