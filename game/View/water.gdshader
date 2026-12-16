shader_type spatial;
render_mode cull_disabled, specular_schlick_ggx;

uniform vec4 deep : source_color;
uniform vec4 shallow : source_color;
varying vec2 coast;

void vertex() {
	coast = (MODEL_MATRIX * vec4(VERTEX, 1.0)).xz;
}

void fragment() {
	float x = coast.x;
	float drift = TIME * 0.86;
	float shore = 13.0 + 0.10 * sin(x * 2.36) + 0.037 * cos(x * 5.46);
	float depth = coast.y - shore - 0.058 * sin(drift + x * 1.47);
	if (depth < 0.0) {
		discard;
	}

	float swell = 0.5 + 0.5 * sin(depth * 7.5 + drift * 1.6 + 0.9 * sin(2.7 * x));
	float pool = 1.0 - smoothstep(0.02, 3.7, depth + 0.2 * sin(2.3 * x + drift));
	vec3 lagoon = mix(deep.rgb, shallow.rgb * vec3(0.64, 1.0, 0.88), pool * (0.48 + 0.11 * swell));
	float foam = 1.0 - smoothstep(0.052, 0.088, depth - 0.021 * sin(x * 9.0 - drift));
	float curl = (1.0 - smoothstep(0.017, 0.042, abs(depth - 0.29 - 0.046 * swell)))
		* smoothstep(-0.1, 0.5, sin(4.5 * x + drift));
	float ripple = cos(23.0 * coast.y + drift * 2.7 + 1.3 * sin(x * 2.2 + depth * 1.8));
	float flecks = smoothstep(0.86, 1.0, ripple) * smoothstep(0.68, 0.98, sin(x * 4.0 + depth * 5.0 + drift));
	ALBEDO = mix(lagoon, vec3(0.61, 0.85, 0.78), max(foam, max(0.5 * curl, 0.26 * flecks)));
	ROUGHNESS = 0.39;
	SPECULAR = 0.3;
}
