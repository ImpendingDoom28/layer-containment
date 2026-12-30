import { PlanetVeins } from "../../entities/effects/PlanetVeins";
import { PlanetAtmosphere } from "../../entities/effects/PlanetAtmosphere";
import { PlanetClouds } from "../../entities/effects/PlanetClouds";
import { Ground, type GroundProps } from "./Ground";
import { Light } from "./Light";
import { Skybox } from "./Skybox";

export const SceneEnvironment = ({
  introGate = false,
}: {
  introGate?: boolean;
}) => (
  <>
    <Skybox introGate={introGate} />
    <Light />
  </>
);

type PlanetSurfaceProps = Pick<GroundProps, "waters"> & {
  cloudFlyThrough?: boolean;
};

// Keep these under the menu spin group. The editor supplies its own draft terrain.
export const PlanetSurface = ({ waters, cloudFlyThrough }: PlanetSurfaceProps) => (
  <>
    <Ground waters={waters} />
    <PlanetVeins />
    <PlanetAtmosphere />
    <PlanetClouds flyThrough={cloudFlyThrough} />
  </>
);
