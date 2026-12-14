<?php

namespace App\Entity;

trait Timestamps
{
    public function getCreatedAt(): \DateTimeImmutable
    {
        return new \DateTimeImmutable();
    }

    public function getUpdatedAt(?string $timezone = null): \DateTimeImmutable
    {
        return new \DateTimeImmutable();
    }
}
