// One rippling surface shared by the grains and their translucent skirt.
// x travels round the rim. Depth 0 is the lip, positive is behind it.
export const surface = /* glsl */`
  uniform highp sampler2D dents, loops;
  float pressure(float lane,float u) {
    return texture(dents,vec2(u,(lane-.5)/3.)).r;
  }
  vec2 mantle(float a, float depth, vec4 S, vec4 M, vec4 P, vec4 D, vec4 A, inout float up, out float lightness) {
    float lobe = sin(3.*a + t*1.1), curl = sin(7.*a - t*2. + 1.3*lobe);
    float comb = sin(15.*a + curl*1.8 - t*2.7);
    float wave = .046*lobe + .028*curl + .012*comb;
    lightness = .91 + .39*curl + .23*comb;
    float r = 1. + wave*M.w - depth*(1. + .28*curl);
    up += D.y*(.12*curl + .08*lobe - 1.8*depth);
    vec2 p = vec2(cos(a),sin(a))*r;
    if (D.w == 1.) {
      float hit = D.x > 0. ? pressure(D.x,a/6.2831853) : 0.;
      float torn = depth*(1.18+.48*curl+.32*comb) + hit*.19;
      float thickness = D.x > 0. ? mix(1.4,.24,A.x) : 1.;
      p = vec2(cos(a),sin(a))*min(1.,1. + thickness*(min(0.,wave) - torn));
      lightness *= 1. - smoothstep(.14,.74,hit);
      lightness *= 1. + .74*sin(3.14159*hit);
    } else if (D.w == 2.) {
      float arc = a/6.2831853 - .5;
      float face = A.x + arc*A.y;
      p = vec2(cos(face),sin(face))*(1. + wave - depth);
      lightness *= 1. - smoothstep(.31,.5,abs(arc));
    } else if (D.w == 3.) {
      vec2 axis = vec2(cos(A.x),sin(A.x));
      p = axis*p.x + vec2(-axis.y,axis.x)*p.y*A.y;
      lightness *= .82 + .32*sin(a);
    } else if (D.w == 8.) {
      float grip = pow(.5+.5*cos(3.*a-A.x+.28*curl),4.);
      p *= 1.-(.09+.07*A.y)*grip;
      up += grip*D.y;
      lightness *= .68 + (1.28+.52*A.y)*grip;
    } else if (D.w == 7.) {
      float spiral = a + depth*1.2 + A.x*1.7;
      p = vec2(cos(spiral),sin(spiral))*(1. + wave + depth*.84);
      up += 14.*depth;
    } else if (D.w == 5.) {
      // A soft loop cups the corners. During the drag one lobe chases the hand.
      vec2 dir = vec2(cos(a),sin(a));
      vec2 oval = dir*A.xy;
      vec2 toward = A.zw/max(1.,length(A.zw));
      float catchUp = pow(max(0.,dot(dir,toward)),6.);
      p = mix(oval,A.zw,.78*catchUp)*r/S.z;
      if (D.x > 0.) {
        float index = fract(a/6.2831853)*96.;
        int i = int(index), row = int(D.x)-1;
        vec2 h = texelFetch(loops,ivec2(i,row),0).xy;
        vec2 next = texelFetch(loops,ivec2((i+1)%96,row),0).xy;
        vec2 tangent = (next-h)/max(.001,length(next-h));
        p = (mix(h,next,fract(index))+vec2(tangent.y,-tangent.x)*(wave*33.-depth*19.))/S.z;
      }
      lightness *= 1.+catchUp*.55;
    } else if (D.w == 6.) {
      float across = sin(a), belly = 1.-across*across;
      float load = pressure(3.,.5+.44*across);
      float crest = cos(a)*(.09+.075*A.w);
      float edge = A.z/S.z*(1.-belly*(.73+.11*A.w));
      float skirt = depth*(.21+.19*belly);
      up += (1.+.58*load)*D.y*belly*(.62+.52*cos(a)-depth);
      p = vec2(-A.y,A.x)*across + A.xy*(edge + crest + .38*wave + .08*load - skirt);
      lightness *= .88 + .93*load + .35*belly;
    }
    float stretch = length(P.xy);
    if (stretch > .001) {
      vec2 h = P.xy/stretch;
      p = p*(1.-.45*stretch) + 1.45*stretch*h*dot(p,h);
    }
    return p*S.z;
  }`;

export const skirtAt = /* glsl */`
  uniform highp sampler2D book;
  uniform float t;
  varying vec4 fold;
  ${surface}
  void spread(int s) {
    vec4 S = texelFetch(book,ivec2(0,s),0), M = texelFetch(book,ivec2(1,s),0);
    vec4 P = texelFetch(book,ivec2(2,s),0), D = texelFetch(book,ivec2(3,s),0), A = texelFetch(book,ivec2(4,s),0);
    float a = (position.x+1.)*3.14159265, depth = .16 - position.y*.27;
    float up = D.z, weight;
    vec2 p = S.xy + mantle(a,depth,S,M,P,D,A,up,weight);
    float gap = P.z >= 1. ? 1. : smoothstep(0.,.045,P.z-fract(.25-a/6.2831853));
    fold = vec4(a,depth,weight*M.y*gap,1.);
    gl_Position = projectionMatrix*modelViewMatrix*vec4(p.x,up,-p.y,1.);
  }`;

export const skirt = /* glsl */`
  varying vec4 fold;
  vec4 film() {
    float a = fold.x, d = fold.y;
    float drift = sin(a*9.-t*2. + sin(a*4.+t));
    float pleat = .5+.5*sin(33.*a + drift*2. + 13.*d - t*3.);
    float band = .5+.5*sin(d*44. + 2.*drift + t*2.);
    float back = smoothstep(-.11,.035,d)*(1.-smoothstep(.06,.425,d));
    float lip = 1.-smoothstep(.005,.09,abs(d-.032+.016*drift));
    float blue = back*(.09+.18*band*band+.1*pleat*pleat) + lip*(.19+.18*pleat);
    return vec4(vec3(.025,.31,.96)*blue + vec3(.035,.18,.18)*lip*band,back*.33)*fold.z;
  }`;
