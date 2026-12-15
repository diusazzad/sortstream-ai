from typing import Dict, List

from pydantic import BaseModel, Field

from .waste_event import MaterialCategory


class MaterialImpactMetrics(BaseModel):
    category: MaterialCategory
    count: int = Field(default=0, ge=0)
    total_mass_kg: float = Field(default=0.0, ge=0.0)
    net_avoided_co2e_kg: float = Field(default=0.0)
    energy_saved_kwh: float = Field(default=0.0)
    landfill_diverted_m3: float = Field(default=0.0, ge=0.0)


class ConveyorTelemetry(BaseModel):
    session_id: str
    items_total: int = Field(default=0, ge=0)
    items_per_minute: float = Field(default=0.0, ge=0.0)
    sorting_purity_percent: float = Field(default=100.0, ge=0.0, le=100.0)
    total_mass_kg: float = Field(default=0.0, ge=0.0)
    total_avoided_co2e_kg: float = Field(default=0.0)
    total_avoided_co2e_metric_tons: float = Field(default=0.0)
    total_energy_saved_kwh: float = Field(default=0.0)
    total_energy_saved_million_btu: float = Field(default=0.0)
    landfill_volume_diverted_m3: float = Field(default=0.0, ge=0.0)
    breakdown_by_material: Dict[str, MaterialImpactMetrics] = Field(
        default_factory=dict
    )


class InspectedItemDetail(BaseModel):
    item_index: int
    material: MaterialCategory
    item_label: str = ""
    confidence: float = Field(ge=0.0, le=1.0)
    bounding_box: List[float] = Field(min_length=4, max_length=4)
    mass_grams: float
    avoided_co2e_kg: float
    energy_saved_kwh: float
    is_hazardous: bool = False
    disposal_guidance: str = ""


class FrameInspectionResponse(BaseModel):
    source: str
    image_width: int
    image_height: int
    items_detected: int
    hazardous_detected: bool
    hazardous_count: int
    total_mass_kg: float
    total_avoided_co2e_kg: float
    total_energy_saved_kwh: float
    engine_mode: str = "heuristic_fallback"
    engine_label: str = "Offline Zero-GPU Heuristic"
    annotated_image_data_url: str
    detections: List[InspectedItemDetail] = Field(default_factory=list)
