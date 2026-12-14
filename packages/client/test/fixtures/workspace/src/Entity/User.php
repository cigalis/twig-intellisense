<?php

namespace App\Entity;

use Doctrine\Common\Collections\Collection;

class User
{
    use Timestamps;

    public string $email = '';

    private string $password = '';

    /** @var Collection<int, Order> */
    private Collection $orders;

    public function getFullName(): string
    {
        return '';
    }

    public function isAdmin(): bool
    {
        return false;
    }

    public function getAddress(): Address
    {
        return new Address();
    }

    /**
     * @return Collection<int, Order>
     */
    public function getOrders(): Collection
    {
        return $this->orders;
    }

    public function hasRole(string $role): bool
    {
        return false;
    }
}
